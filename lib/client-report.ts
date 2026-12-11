// lib/client-report.ts — keep the finished report in the browser.
//
// The job store is per-instance on serverless (lib/jobs.ts): after a
// check finishes, GET /api/jobs/:id/report can 404 when it lands on a
// different instance than the one that ran the job. The Checking screen
// already receives the full report over its SSE stream (the "report"
// event), so it saves it here; the report and letter pages read it from
// sessionStorage first and only fall back to the API. A refresh loses
// it — the pages then try the API and show the honest "run the check
// again" state if that misses too. sessionStorage (not localStorage):
// the report is the user's own export analysis and must not linger
// past the tab (spec §7).

import type { Report } from "./report";

function key(jobId: string): string {
  return `article15-report-${jobId}`;
}

export function saveReportForJob(jobId: string, report: Report): void {
  try {
    sessionStorage.setItem(key(jobId), JSON.stringify(report));
  } catch {
    // Storage full or unavailable: the API fallback still applies.
  }
}

export function loadReportForJob(jobId: string): Report | null {
  try {
    const raw = sessionStorage.getItem(key(jobId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Report;
    if (!parsed || typeof parsed !== "object" || !parsed.company) return null;
    return parsed;
  } catch {
    return null;
  }
}
