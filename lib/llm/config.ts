// lib/llm/config.ts — LLM configuration.
//
// LLM provider is OpenAI (Francis, 2026-12-11; supersedes the spec's
// Anthropic references in §3.1/§11). Official SDK: `openai`.
// Model name stays in config: OPENAI_MODEL, default gpt-4o — the model
// proven in GovMind — env-overridable to gpt-4o-mini.
//
// TODO: no key is available yet. The OpenAI key is the same one as GovMind;
// it lives in GovMind's Render env and cannot be read back out of Render,
// so it must be supplied via secure entry or pasted into the new host's
// env at deploy time. Never put it in the repo.

import OpenAI from "openai";

export const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o";

let client: OpenAI | null = null;

/** Lazily creates the OpenAI client. Throws a clear error when
 *  OPENAI_API_KEY is missing instead of failing deep inside a request. */
export function getOpenAIClient(): OpenAI {
  if (client) return client;
  if (!process.env.OPENAI_API_KEY) {
    throw new Error(
      "OPENAI_API_KEY is not set. Set it in .env (see .env.example).",
    );
  }
  client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}
