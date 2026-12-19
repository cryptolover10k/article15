// lib/pipeline/agent-steps.ts — pipeline steps 2–5 (spec §4.1).
//
// Step 1 (unpack) runs in lib/pipeline/unpack.ts and hands its sandbox
// to runAgentSteps, which runs steps 2–5 in the SAME sandbox. The
// sandbox is destroyed by unpack.ts's finally block — never here.
//
// Two layers:
//  - Deterministic layer (always runs, no key needed): built-in parsers
//    (lib/parsers/*, run in the sandbox), the cover-letter scan, the
//    policy fetch + extraction, and the checks engine (lib/checks/*).
//    This alone produces the seed's 9/6/1.
//  - Agent layer (runs when OPENAI_API_KEY is set and there are unknown
//    files): the OpenAI agent loop (lib/agent/*) writes parsers for
//    formats the built-ins could not read — the Sandcovery moment
//    (spec §4.3). When no key is set, unknown binary files fall back to
//    the deterministic sniffer (lib/parsers/unknown_sniffer.py); that
//    fallback is logged as such and never emits an agent_parser event,
//    so a live agent run is never faked.

import { readFile as readLocalFile } from "node:fs/promises";
import { join } from "node:path";
import { emit, type Job } from "@/lib/jobs";
import type { Sandbox } from "@/lib/sandbox/types";
import { MissingOpenAIKeyError, runAgentLoop } from "@/lib/agent/loop";
import { fetchPolicy } from "@/lib/policy/fetch";
import { extractPolicy, type PolicyItem } from "@/lib/policy/extract";
import { extractReplySignals } from "@/lib/checks/reply-signals";
import {
  evaluateArticle15,
  type Article15Inputs,
} from "@/lib/checks/article15";
import { evaluatePolicyChecks } from "@/lib/checks/policy";
import { scoreChecks } from "@/lib/checks/score";
import type { Holding, Report } from "@/lib/report";

const PARSER_FILES = [
  "spotify.py",
  "instagram.py",
  "takeout.py",
  "generic.py",
  "run_parsers.py",
  "reply_scan.py",
  "unknown_sniffer.py",
];

const MACHINE_READABLE_EXTS = new Set([
  ".json",
  ".csv",
  ".xml",
  ".sqlite",
  ".db",
  ".html",
  ".htm",
]);

const MAX_PARSER_OUTPUT_BYTES = 2_000_000;

interface ParserOutput {
  holdings: Holding[];
  unknownFiles: { path: string; size: number; reason: string }[];
  notes?: string[];
}

interface ResolvedPolicy {
  url: string;
  fetched: boolean;
  versionDate?: string;
  sections: number;
  items: PolicyItem[];
  contactEmail?: string;
}

function safeJsonParse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Resolve the policy for a job (spec §4.1 step 3).
 *  1. An explicit URL from the user wins (fetched over HTTP).
 *  2. Tunewave (the demo company): the fictional policy is a committed
 *     file, served at /demo/tunewave-privacy. It is read from disk
 *     rather than HTTP-fetched from our own route — the content is
 *     identical, and the fetcher's public-host rule would (rightly)
 *     block localhost.
 *  3. Otherwise: no known policy. The report still renders (spec §10.6).
 */
async function resolvePolicy(job: Job): Promise<ResolvedPolicy> {
  if (job.policyUrl) {
    const fetched = await fetchPolicy(job.policyUrl);
    const extracted = extractPolicy(fetched.html);
    return {
      url: fetched.finalUrl,
      fetched: true,
      versionDate: extracted.versionDate,
      sections: extracted.sections,
      items: extracted.items,
      contactEmail: extracted.contactEmail,
    };
  }
  if (job.company.trim().toLowerCase().includes("tunewave")) {
    const html = await readLocalFile(
      join(process.cwd(), "seed", "tunewave_privacy.html"),
      "utf8",
    );
    const extracted = extractPolicy(html);
    const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "");
    return {
      url: base ? `${base}/demo/tunewave-privacy` : "/demo/tunewave-privacy",
      fetched: true,
      versionDate: extracted.versionDate,
      sections: extracted.sections,
      items: extracted.items,
      contactEmail: extracted.contactEmail,
    };
  }
  return { url: "", fetched: false, sections: 0, items: [] };
}

/** Run steps 2–5 for a job, in the sandbox step 1 created. */
export async function runAgentSteps(job: Job, sandbox: Sandbox): Promise<void> {
  const notes: string[] = [];
  const log = (verb: string, target: string, result: string) =>
    emit(job, { type: "log", verb, target, result });
  const step = (
    n: number,
    label: string,
    detail: string,
    progress: number,
  ) => {
    job.currentStep = n;
    job.progress = progress;
    emit(job, { type: "step", step: n, of: 5, label, detail, progress });
  };

  // --- Policy first, silently: the agent loop (step 2) needs the policy
  // items as context, but the step-3 event is emitted at step 3 so the
  // Checking screen's step order stays 1–5.
  let policy: ResolvedPolicy = {
    url: "",
    fetched: false,
    sections: 0,
    items: [],
  };
  try {
    policy = await resolvePolicy(job);
  } catch (error) {
    // Policy fetch failed: the report still renders (spec §10.6).
    job.policyFetchFailed = true;
    log(
      "policy",
      job.company,
      `could not be read: ${error instanceof Error ? error.message : "fetch failed"}`,
    );
  }
  if (job.cancelled) return;

  // --- Step 2: Sort — deterministic parsers in the sandbox.
  step(
    2,
    "Sorting your data into categories",
    "Running the built-in parsers…",
    30,
  );
  for (const name of PARSER_FILES) {
    const content = await readLocalFile(
      join(process.cwd(), "lib", "parsers", name),
      "utf8",
    );
    await sandbox.writeFile(`/work/parsers/${name}`, content);
  }
  const parsed = await sandbox.exec(
    "python3 /work/parsers/run_parsers.py /work/export /work/holdings.json",
    { timeoutMs: 120_000 },
  );
  if (parsed.exitCode !== 0) {
    throw new Error(
      `The built-in parsers failed: ${parsed.stderr.slice(0, 200)}`,
    );
  }
  const parserOutput = safeJsonParse<ParserOutput>(
    await sandbox.readFile("/work/holdings.json", MAX_PARSER_OUTPUT_BYTES),
  );
  if (!parserOutput || !Array.isArray(parserOutput.holdings)) {
    throw new Error("The parsers did not return a holdings file.");
  }
  const holdings: Holding[] = [...parserOutput.holdings];
  const unknownFiles = parserOutput.unknownFiles ?? [];
  for (const h of holdings) {
    log(
      "parse",
      h.files[0] ?? h.label,
      `${h.count.toLocaleString("en-US")} ${h.label}`,
    );
  }
  for (const note of parserOutput.notes ?? []) {
    log("note", "parsers", note);
  }
  if (job.cancelled) return;

  // Cover letter: the reply scan only finds and reads the files; the
  // Article 15 signal rules run in TypeScript (lib/checks/*).
  const scanned = await sandbox.exec(
    "python3 /work/parsers/reply_scan.py /work/export",
    { timeoutMs: 60_000 },
  );
  if (scanned.exitCode !== 0) {
    log("note", "reply scan", "the cover letter could not be read");
  }
  const cover = safeJsonParse<{
    coverFiles?: { path: string; text: string }[];
  }>(scanned.stdout);
  const coverText = (cover?.coverFiles ?? [])
    .map((f) => f.text)
    .join("\n");
  const coverFiles = (cover?.coverFiles ?? []).map((f) => f.path);
  if (coverFiles.length > 0) {
    log("read", coverFiles.join(", "), "cover letter");
  }
  if (job.cancelled) return;

  // --- Agent layer (still step 2): unknown formats are the agent's job.
  let agentUsed = false;
  // The agent's evidence supplies wording only — the rules in
  // lib/checks/article15.ts decide every status.
  const agentEvidence: {
    evidence: Record<string, string>;
    files: Record<string, string[]>;
  } = { evidence: {}, files: {} };
  const ARTICLE_15_IDS = new Set([
    "copy",
    "purposes",
    "categories",
    "recipients",
    "retention",
    "source",
    "automated",
    "rights",
    "transfers",
  ]);
  if (process.env.OPENAI_API_KEY && unknownFiles.length > 0) {
    try {
      const result = await runAgentLoop(job, sandbox, {
        inventory: job.inventory,
        holdings,
        unknownFiles: unknownFiles.map((f) => ({
          path: f.path,
          size: f.size,
        })),
        policyItems: policy.items,
        policyUrl: policy.url,
      });
      agentUsed = true;
      job.agentLimited = result.limited;
      if (result.limited) {
        notes.push(
          "We stopped early on a few files. Items we couldn’t test are marked unclear.",
        );
      }
      for (const [checkId, ev] of Object.entries(result.state.evidence)) {
        if (!ARTICLE_15_IDS.has(checkId)) continue;
        agentEvidence.evidence[checkId] = ev.evidence;
        if (ev.files.length > 0) agentEvidence.files[checkId] = ev.files;
      }
      // Merge the agent's categories (new labels only — the deterministic
      // counts are exact) and credit its parser script on the holding.
      if (result.state.parserEvents.length === 1) {
        const script = result.state.parserEvents[0].script;
        for (const c of result.state.categories) {
          if (!c.parsedBy) c.parsedBy = script;
        }
      }
      for (const c of result.state.categories) {
        if (
          !holdings.some(
            (h) => h.label.toLowerCase() === c.label.toLowerCase(),
          )
        ) {
          holdings.push(c);
        }
      }
    } catch (error) {
      if (error instanceof MissingOpenAIKeyError) {
        // The key vanished between the check above and the loop: fall
        // through to the deterministic fallback below.
        log("agent", "OpenAI agent", "unavailable — no API key");
      } else {
        throw error;
      }
    }
  }
  if (job.cancelled) return;

  // --- Deterministic fallback for unknown files (no key, or the agent
  // failed): the binary sniffer. Logged as a fallback, never as an
  // agent_parser event (spec §4.3 is the agent's moment, not this).
  if (!agentUsed && unknownFiles.length > 0) {
    notes.push(
      "The AI agent was unavailable (no API key set), so this report was produced by the deterministic parsers and checks.",
    );
    for (const file of unknownFiles) {
      // The path comes from the zip listing, so it is untrusted input:
      // only run the sniffer on a safe relative path (no shell
      // metacharacters, no ".."), single-quoted in the command.
      if (
        !/^[A-Za-z0-9._\-/]+$/.test(file.path) ||
        file.path.split("/").includes("..")
      ) {
        log("unknown", file.path, "could not be parsed — unsafe filename");
        continue;
      }
      const safePath = `'${file.path.replace(/'/g, "'\\''")}'`;
      const sniffed = await sandbox.exec(
        `python3 /work/parsers/unknown_sniffer.py /work/export/${safePath}`,
        { timeoutMs: 60_000 },
      );
      const sniff = safeJsonParse<{
        format?: string;
        count?: number;
        examples?: string[];
      }>(sniffed.stdout);
      if (sniff && typeof sniff.count === "number" && sniff.count > 0) {
        // Label from the filename, not assumed: only an ad-targeting
        // file is "ad-interest labels"; anything else is just labels.
        const baseName = file.path.split("/").pop() ?? file.path;
        const isAdFile = /ad/i.test(baseName);
        const label = isAdFile
          ? "ad-interest labels about you"
          : `labels in ${baseName}`;
        holdings.push({
          label,
          count: sniff.count,
          files: [file.path],
          examples: sniff.examples ?? [],
          parsedBy: "unknown_sniffer.py (deterministic fallback)",
        });
        log(
          "parse",
          file.path,
          `${sniff.count.toLocaleString("en-US")} ${label} (binary sniffer fallback)`,
        );
      } else {
        log("unknown", file.path, "could not be parsed — no parser available");
      }
    }
  }
  if (job.cancelled) return;

  // --- Step 3: Read policy (the event for the policy resolved above).
  step(
    3,
    `Reading ${job.company}’s privacy policy`,
    policy.fetched
      ? `Version dated ${policy.versionDate ?? "unknown"} · section 3 of ${policy.sections}`
      : "We couldn’t read the policy.",
    55,
  );
  if (!policy.fetched) job.policyFetchFailed = true;
  if (job.cancelled) return;

  // --- Step 4: Compare — policy items against the export.
  step(
    4,
    "Comparing the policy with your export",
    `${policy.items.length} data types in the policy`,
    70,
  );
  const policyChecks = evaluatePolicyChecks(
    policy.items,
    holdings,
    job.fileCount,
  );
  if (policy.fetched && policy.items.length === 0) {
    // A fetched policy that yields no data types must not silently
    // drop the comparison (finding C03): say so in the report.
    notes.push(
      "The privacy policy was fetched, but no data types could be extracted from it, so the policy-versus-export comparison was skipped.",
    );
  }
  for (const pc of policyChecks) {
    if (pc.status === "missing") {
      log("missing", pc.label, `policy ${pc.section} — not in the export`);
    }
  }
  if (job.cancelled) return;

  // --- Step 5: Check the Article 15 information (deterministic rules).
  step(
    5,
    "Checking the Article 15 information",
    "Applying the deterministic checks…",
    85,
  );
  const signals = extractReplySignals(coverText);
  const machineReadableFiles = job.inventory.filter((i) =>
    MACHINE_READABLE_EXTS.has(i.extension),
  ).length;
  const inferenceHolding = holdings.find((h) =>
    /trait|inference|taste profile/i.test(h.label),
  );
  const hasAdInterests = holdings.some((h) => /ad[- ]?interest/i.test(h.label));
  const inputs: Article15Inputs = {
    machineReadableFiles,
    fileCount: job.fileCount,
    categoryCount: holdings.length,
    purposesStated: signals.purposesStated,
    categoriesListed: signals.categoriesListed,
    recipientsNamed: signals.recipientsNamed,
    recipientsCategoriesSpecific: signals.recipientsCategoriesSpecific,
    recipientsVagueOnly: signals.recipientsVagueOnly,
    recipientsVaguePhrase: signals.recipientsVaguePhrase,
    recipientsNoneStated: signals.recipientsNoneStated,
    retentionStated: signals.retentionStated,
    sourceStated: signals.sourceStated,
    inferredOrThirdPartyPresent:
      Boolean(inferenceHolding) || hasAdInterests,
    automatedStated: signals.automatedStated,
    automatedLogicExplained: signals.automatedLogicExplained,
    inferencesPresent: Boolean(inferenceHolding),
    inferenceCount: inferenceHolding?.count,
    rightsRectify: signals.rightsRectify,
    rightsErase: signals.rightsErase,
    rightsRestrict: signals.rightsRestrict,
    rightsObject: signals.rightsObject,
    rightsComplain: signals.rightsComplain,
    transfersMentioned: signals.transfersMentioned,
    transfersSafeguardsStated: signals.transfersSafeguardsStated,
  };
  const article15 = evaluateArticle15(inputs, agentEvidence);
  const score = scoreChecks(article15, policyChecks);
  const report: Report = {
    company: job.company,
    law: job.law,
    createdAt: new Date().toISOString(),
    export: {
      fileName: job.fileName,
      sizeBytes: job.fileSize,
      fileCount: job.fileCount,
      folders: job.folders,
    },
    policy: {
      url: policy.url,
      versionDate: policy.versionDate,
      sections: policy.sections,
      fetched: policy.fetched,
      ...(policy.contactEmail
        ? { contactEmail: policy.contactEmail }
        : {}),
    },
    score,
    article15,
    policyChecks,
    holdings,
    ...(notes.length > 0 ? { notes } : {}),
  };
  job.report = report;
  step(
    5,
    "Checking the Article 15 information",
    `${score.found} of ${score.total} checks passed`,
    100,
  );
  log(
    "score",
    `${job.company}’s reply`,
    `${score.found} of ${score.total} checks passed`,
  );
}
