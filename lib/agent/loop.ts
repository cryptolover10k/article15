// lib/agent/loop.ts — the agent loop (spec §4.2).
//
// OpenAI tool-calling loop over the 7 tools in lib/agent/tools.ts.
// Limits (spec §4.2): max 40 tool calls, max 8 run_python calls,
// 6-minute wall clock. When a limit is hit, the loop finishes with what
// is known and the report marks untested items unclear — it never
// invents results.
//
// The loop throws MissingOpenAIKeyError when no OPENAI_API_KEY is set;
// the pipeline catches that and runs the deterministic path instead
// (lib/pipeline/agent-steps.ts). No key is ever read from anywhere else.

import OpenAI from "openai";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompts";
import {
  AGENT_TOOLS,
  emptyAgentState,
  executeToolCall,
  type AgentState,
  type AgentToolContext,
} from "./tools";
import { emit, type InventoryItem, type Job } from "@/lib/jobs";
import type { Holding } from "@/lib/report";
import type { PolicyItem } from "@/lib/policy/extract";
import type { Sandbox } from "@/lib/sandbox/types";

export const MAX_TOOL_CALLS = 40;
export const MAX_RUN_PYTHON = 8;
export const WALL_CLOCK_MS = 6 * 60 * 1000;

export interface AgentLoopInput {
  inventory: InventoryItem[];
  holdings: Holding[];
  unknownFiles: { path: string; size: number }[];
  policyItems: PolicyItem[];
  policyUrl: string;
}

export interface AgentLoopResult {
  state: AgentState;
  limited: boolean;
  reason?: string;
}

export class MissingOpenAIKeyError extends Error {
  constructor() {
    super(
      "OPENAI_API_KEY is not set. Supply the GovMind OpenAI key via secure entry or the host env (see .env.example).",
    );
    this.name = "MissingOpenAIKeyError";
  }
}

export async function runAgentLoop(
  job: Job,
  sandbox: Sandbox,
  input: AgentLoopInput,
): Promise<AgentLoopResult> {
  if (!process.env.OPENAI_API_KEY) throw new MissingOpenAIKeyError();
  const model = process.env.OPENAI_MODEL || "gpt-4o";
  const client = new OpenAI();
  const state = emptyAgentState();

  const ctx: AgentToolContext = {
    job,
    sandbox,
    inventory: input.inventory,
    state,
    emitLog: (verb, target, result) =>
      emit(job, { type: "log", verb, target, result }),
    emitParser: (script, result) =>
      emit(job, { type: "agent_parser", script, result }),
  };

  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: buildUserPrompt({
        company: job.company,
        law: job.law,
        fileName: job.fileName,
        fileCount: job.fileCount,
        folders: job.folders,
        holdings: input.holdings,
        unknownFiles: input.unknownFiles,
        policyItems: input.policyItems,
        policyUrl: input.policyUrl,
      }),
    },
  ];

  const deadline = Date.now() + WALL_CLOCK_MS;
  let limited = false;
  let reason: string | undefined;
  let textOnlyTurns = 0;

  while (!state.finished) {
    if (state.toolCallCount >= MAX_TOOL_CALLS) {
      limited = true;
      reason = "tool-call limit (40)";
      break;
    }
    if (Date.now() >= deadline) {
      limited = true;
      reason = "6-minute wall-clock limit";
      break;
    }
    const response = await client.chat.completions.create({
      model,
      messages,
      tools: AGENT_TOOLS,
    });
    const message = response.choices[0]?.message;
    if (!message) {
      limited = true;
      reason = "empty model response";
      break;
    }
    messages.push(message);
    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) {
      // Text without a tool call: nudge once, then stop rather than loop.
      textOnlyTurns += 1;
      if (
        textOnlyTurns >= 2 ||
        /done|finished|complete/i.test(message.content ?? "")
      ) {
        break;
      }
      messages.push({
        role: "user",
        content: "Continue with a tool call, or call finish() if you are done.",
      });
      continue;
    }
    textOnlyTurns = 0;
    for (const call of toolCalls) {
      if (call.type !== "function") continue;
      state.toolCallCount += 1;
      const result = await executeToolCall(
        call.function.name,
        call.function.arguments,
        ctx,
      );
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
      if (state.finished) break;
      if (state.toolCallCount >= MAX_TOOL_CALLS) {
        limited = true;
        reason = "tool-call limit (40)";
        break;
      }
    }
  }

  if (limited) {
    emit(job, {
      type: "log",
      verb: "agent",
      target: "agent loop",
      result: `Stopped early (${reason}). Items we couldn't test are marked unclear.`,
    });
  }
  return { state, limited, reason };
}
