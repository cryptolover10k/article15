// lib/jobs.ts — in-memory job store (spec §3.1, §6).
//
// One Map<jobId, Job> on the server, no database. A job is cleared on
// finish/timeout: the report (when it exists) is kept 30 minutes after
// `done`, then dropped. The sandbox is destroyed by the pipeline's
// finally block, on cancel, and on job timeout — never left running.
//
// NOTE: the store lives in module scope, so it resets if the server
// process restarts (dev reloads included). That is acceptable for v1:
// a restarted server returns 404 for old jobs and the UI tells the user
// to run the check again (spec §10.6, "Job expired").

import type { Report } from "./report";

export type Law = "gdpr" | "ukgdpr" | "ccpa";

export type JobStatus =
  | "created"
  | "running"
  | "done"
  | "error"
  | "cancelled"
  | "expired";

/** SSE event shapes, spec §6. `seq` is assigned by emit() so the
 *  events route and the Checking screen can de-duplicate replays. */
export interface JobEvent {
  seq: number;
  type: "step" | "log" | "agent_parser" | "report" | "error" | "done";
  step?: number;
  of?: number;
  label?: string;
  detail?: string;
  progress?: number;
  verb?: string;
  target?: string;
  result?: string;
  script?: string;
  message?: string;
  jobId?: string;
  fileCount?: number;
  /**
   * The finished report, on the "report" event only. The store is
   * per-instance on serverless (see the header of this file), so a later
   * GET /api/jobs/:id/report can 404 on another instance — the Checking
   * screen saves this payload to sessionStorage and the report/letter
   * pages read it there first (lib/client-report.ts).
   */
  report?: Report;
}

export interface InventoryItem {
  path: string;
  size: number;
  extension: string;
  /** First 200 bytes as text (binary shows as replacement chars).
   *  Never logged server-side; shown only as a file sniff. */
  sniff: string;
}

export interface Job {
  id: string;
  company: string;
  law: Law;
  policyUrl?: string;
  fileName: string;
  fileSize: number;
  status: JobStatus;
  createdAt: number;
  doneAt?: number;
  /** Events in emission order (replayed to late SSE joiners). */
  events: JobEvent[];
  listeners: Set<(event: JobEvent) => void>;
  inventory: InventoryItem[];
  fileCount: number;
  folders: number;
  totalUncompressedBytes: number;
  error?: string;
  /** Spooled upload on the API server, deleted once it is inside the
   *  sandbox (see POST /api/jobs). Never logged, never served. */
  tempFilePath?: string;
  tempDir?: string;
  sandboxId?: string;
  cancelled: boolean;
  currentStep: number;
  progress: number;
  /** Set by the pipeline so DELETE can destroy a live sandbox. */
  destroySandbox?: () => Promise<void>;
  /** The finished report (spec §8), set by steps 2–5. */
  report?: Report;
  /** True when the agent loop hit a limit (spec §10.6). */
  agentLimited?: boolean;
  /** True when the privacy policy could not be fetched (spec §10.6). */
  policyFetchFailed?: boolean;
}

/** Job expires 30 minutes after `done` (spec §6). */
export const JOB_TTL_AFTER_DONE_MS = 30 * 60 * 1000;
/** A job that never finishes is expired after 25 minutes (past the
 *  20-minute sandbox TTL, so its sandbox is already gone). */
const JOB_MAX_AGE_MS = 25 * 60 * 1000;

const jobs = new Map<string, Job>();

export function createJob(input: {
  company: string;
  law: Law;
  policyUrl?: string;
  fileName: string;
  fileSize: number;
  tempFilePath: string;
  tempDir: string;
  totalUncompressedBytes: number;
}): Job {
  const job: Job = {
    id: crypto.randomUUID(),
    company: input.company,
    law: input.law,
    policyUrl: input.policyUrl,
    fileName: input.fileName,
    fileSize: input.fileSize,
    status: "created",
    createdAt: Date.now(),
    events: [],
    listeners: new Set(),
    inventory: [],
    fileCount: 0,
    folders: 0,
    totalUncompressedBytes: input.totalUncompressedBytes,
    tempFilePath: input.tempFilePath,
    tempDir: input.tempDir,
    cancelled: false,
    currentStep: 0,
    progress: 0,
  };
  jobs.set(job.id, job);
  return job;
}

/** Look a job up. Returns undefined when it never existed or expired
 *  (expired jobs are dropped from the map when noticed). */
export function getJob(id: string): Job | undefined {
  const job = jobs.get(id);
  if (!job) return undefined;
  if (isExpired(job)) {
    job.status = "expired";
    jobs.delete(id);
    return undefined;
  }
  return job;
}

function isExpired(job: Job): boolean {
  const now = Date.now();
  if (job.doneAt && now - job.doneAt > JOB_TTL_AFTER_DONE_MS) return true;
  if (!job.doneAt && now - job.createdAt > JOB_MAX_AGE_MS) return true;
  return false;
}

/** Append an event to the job's history and notify live SSE listeners. */
export function emit(
  job: Job,
  event: Omit<JobEvent, "seq">,
): JobEvent {
  const full: JobEvent = { ...event, seq: job.events.length };
  job.events.push(full);
  for (const listener of [...job.listeners]) {
    try {
      listener(full);
    } catch {
      // A broken listener must not break the pipeline.
    }
  }
  return full;
}

/** Subscribe to live events. Returns an unsubscribe function. */
export function subscribe(
  job: Job,
  listener: (event: JobEvent) => void,
): () => void {
  job.listeners.add(listener);
  return () => {
    job.listeners.delete(listener);
  };
}

/** Cancel a job: flag it (the pipeline checks between steps), destroy
 *  a live sandbox, and keep the record so GET can report "cancelled"
 *  until it expires. Returns false when the job does not exist. */
export async function cancelJob(id: string): Promise<boolean> {
  const job = jobs.get(id);
  if (!job) return false;
  job.cancelled = true;
  job.status = "cancelled";
  job.doneAt = Date.now();
  if (job.destroySandbox) {
    try {
      await job.destroySandbox();
    } catch {
      // Already gone: not an error.
    }
    job.destroySandbox = undefined;
  }
  return true;
}

/** Periodic sweep for expired jobs. Started once per server process
 *  (guarded via globalThis so dev reloads don't stack intervals). */
const SWEEP_KEY = "__article15_job_sweep_started";
if (
  typeof globalThis !== "undefined" &&
  !(globalThis as Record<string, unknown>)[SWEEP_KEY]
) {
  (globalThis as Record<string, unknown>)[SWEEP_KEY] = true;
  setInterval(() => {
    for (const [id, job] of jobs) {
      if (isExpired(job)) jobs.delete(id);
    }
  }, 60_000).unref();
}
