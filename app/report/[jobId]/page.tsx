// app/report/[jobId]/page.tsx — Screen 3 · Report (spec §10.5).
//
// Summary card with the ScoreGrid, the checks table, the missing
// policy cards, and the holding tiles. Fetches GET /api/jobs/:id/report.
// The follow-up letter screen arrives in Milestone 4 — the primary
// button links to it; until then the route does not exist yet.

"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { ScoreGrid } from "@/components/ScoreGrid";
import { StatusSquare, statusLabel } from "@/components/StatusSquare";
import { ChecksTable } from "@/components/ChecksTable";
import { MissingCard } from "@/components/MissingCard";
import { HoldingTile } from "@/components/HoldingTile";
import type { Report } from "@/lib/report";
import { loadReportForJob } from "@/lib/client-report";
import { headline, subline } from "@/lib/checks/score";

const LAW_LABELS: Record<string, string> = {
  gdpr: "GDPR",
  ukgdpr: "UK GDPR",
  ccpa: "CCPA",
};

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; report: Report }
  | { kind: "not-found" }
  | { kind: "not-ready"; message: string }
  | { kind: "error"; message: string };

function ReportClient({ jobId }: { jobId: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [policyUrl, setPolicyUrl] = useState("");

  useEffect(() => {
    let alive = true;
    async function load() {
      // Prefer the copy the Checking screen saved from the SSE stream:
      // the API can 404 on serverless when it lands on another
      // instance than the one that ran the job (lib/client-report.ts).
      const stored = loadReportForJob(jobId);
      if (stored) {
        if (alive) setState({ kind: "ready", report: stored });
        return;
      }
      try {
        const res = await fetch(`/api/jobs/${jobId}/report`);
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          company?: string;
        };
        if (!alive) return;
        if (res.ok && data.company) {
          setState({ kind: "ready", report: data as Report });
        } else if (res.status === 404) {
          setState({ kind: "not-found" });
        } else if (res.status === 409) {
          setState({
            kind: "not-ready",
            message: data.error ?? "The report is not ready yet.",
          });
        } else {
          setState({
            kind: "error",
            message: data.error ?? "Could not load the report.",
          });
        }
      } catch {
        if (alive) {
          setState({
            kind: "error",
            message:
              "Could not reach the server. Check your connection and try again.",
          });
        }
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [jobId]);

  if (state.kind === "loading") {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10" aria-busy="true">
        <div className="h-4 w-32 rounded-table bg-divider" />
        <div className="mt-6 h-10 w-2/3 rounded-table bg-divider" />
        <div className="mt-10 h-64 rounded-card bg-divider" />
        <div className="mt-10 h-64 rounded-card bg-divider" />
      </div>
    );
  }

  if (state.kind === "not-found") {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10">
        <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
          This report was deleted
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          This report was deleted after 30 minutes to protect your data.
          Run the check again.
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex min-h-12 items-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
        >
          Back to upload
        </Link>
      </div>
    );
  }

  if (state.kind === "not-ready" || state.kind === "error") {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10">
        <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
          The report isn&rsquo;t ready
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          {state.message}
        </p>
        <Link
          href={`/check/${jobId}`}
          className="mt-8 inline-flex min-h-12 items-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
        >
          Back to the check
        </Link>
      </div>
    );
  }

  const report = state.report;
  const { score } = report;
  const allFound = score.missing === 0 && score.unclear === 0;
  const missingPolicy = report.policyChecks.filter(
    (c) => c.status === "missing",
  );
  const foundPolicy = report.policyChecks.filter(
    (c) => c.status === "found",
  );
  const article15Counts = {
    found: report.article15.filter((c) => c.status === "found").length,
    missing: report.article15.filter((c) => c.status === "missing").length,
    unclear: report.article15.filter((c) => c.status === "unclear").length,
  };
  const policyCounts = {
    found: foundPolicy.length,
    missing: missingPolicy.length,
  };
  const lawLabel = LAW_LABELS[report.law] ?? "GDPR";

  return (
    <div className="mx-auto max-w-content px-5 py-10 sm:px-10 sm:py-14">
      {/* Summary card */}
      <section
        aria-labelledby="report-headline"
        className="rounded-card border border-border bg-surface p-7 sm:p-9"
      >
        <div className="flex flex-col gap-8 sm:flex-row sm:items-start">
          <div className="hidden sm:block">
            <ScoreGrid
              found={score.found}
              missing={score.missing}
              unclear={score.unclear}
              size={136}
            />
          </div>
          <div className="sm:hidden">
            <ScoreGrid
              found={score.found}
              missing={score.missing}
              unclear={score.unclear}
              size={72}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
              Report · {report.company} ·{" "}
              {new Date(report.createdAt).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
            <h1
              id="report-headline"
              className="mt-4 font-display text-[22px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[40px]"
            >
              {headline(report.company, score)}
            </h1>
            <p className="mt-3 text-[17px] leading-relaxed text-text-2">
              {subline(score)}
            </p>
            <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {(["found", "missing", "unclear"] as const).map((status) => (
                <li key={status} className="flex items-center gap-2">
                  <StatusSquare status={status} />
                  <span
                    className={
                      status === "found"
                        ? "text-ink"
                        : "font-semibold text-missing-text"
                    }
                  >
                    {statusLabel(status)} (
                    {status === "found"
                      ? score.found
                      : status === "missing"
                        ? score.missing
                        : score.unclear}
                    )
                  </span>
                </li>
              ))}
            </ul>
            <div className="no-print mt-7 flex flex-col gap-3 sm:flex-row">
              {allFound ? (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-12 items-center justify-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
                >
                  Download report
                </button>
              ) : (
                <Link
                  href={`/report/${jobId}/letter`}
                  className="inline-flex min-h-12 items-center justify-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
                >
                  Draft follow-up request
                </Link>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-12 items-center justify-center rounded-btn border border-border-strong bg-transparent px-6 font-display text-[17px] font-semibold text-ink hover:bg-surface-2"
              >
                Download report (PDF)
              </button>
            </div>
            <p className="mt-4 text-[13px] text-muted">
              Based on what {report.company} sent. Not legal advice.
            </p>
          </div>
        </div>
      </section>

      {/* Phone: "Missing or unclear" list (spec §10.5 screen 5). */}
      {!allFound && (
        <section
          aria-labelledby="missing-list-heading"
          className="mt-8 sm:hidden"
        >
          <h2
            id="missing-list-heading"
            className="font-display text-[19px] font-semibold text-ink"
          >
            Missing or unclear
          </h2>
          <ul className="mt-4 divide-y divide-divider rounded-table border border-border bg-surface">
            {[
              ...report.article15.filter((c) => c.status !== "found"),
              ...report.policyChecks.filter((c) => c.status !== "found"),
            ].map((check) => (
              <li key={check.id} className="flex items-start gap-3 px-5 py-4">
                <span className="mt-1.5">
                  <StatusSquare status={check.status} />
                </span>
                <span>
                  <span className="block text-[15px] font-medium text-ink">
                    {check.label}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-muted">
                    {statusLabel(check.status)} — {check.evidence}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Agent / limit notes (muted, never orange — spec §10.6). */}
      {report.notes && report.notes.length > 0 && (
        <div className="mt-6 rounded-table border border-border bg-surface-2 p-5">
          {report.notes.map((note, i) => (
            <p key={i} className="text-sm leading-relaxed text-muted">
              {note}
            </p>
          ))}
        </div>
      )}

      {/* Article 15 checks */}
      <section aria-labelledby="article15-heading" className="mt-10">
        <h2
          id="article15-heading"
          className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.01em] text-ink"
        >
          What the law says they must tell you
        </h2>
        <p className="mt-2 font-mono text-[12px] text-muted">
          Article 15(1)–(3) {lawLabel} · {article15Counts.found} found,{" "}
          {article15Counts.missing} missing, {article15Counts.unclear}{" "}
          unclear
        </p>
        {report.law === "ccpa" && (
          <p className="mt-2 max-w-[720px] text-[13px] leading-relaxed text-muted">
            CCPA (California): this check runs the GDPR Article 15 item set
            with CCPA wording. Partial support in v1.
          </p>
        )}
        <div className="mt-5">
          <ChecksTable checks={report.article15} />
        </div>
      </section>

      {/* Policy vs export */}
      <section aria-labelledby="policy-heading" className="mt-10">
        <h2
          id="policy-heading"
          className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.01em] text-ink"
        >
          Their policy says they collect it. Your export doesn&rsquo;t have
          it.
        </h2>
        {report.policy.fetched ? (
          <>
            <p className="mt-2 font-mono text-[12px] text-muted">
              {report.policy.sections} data types in policy §3 ·{" "}
              {policyCounts.found} found, {policyCounts.missing} missing
            </p>
            {missingPolicy.length > 0 ? (
              <div className="mt-5 grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
                {missingPolicy.map((check) => (
                  <MissingCard key={check.id} check={check} />
                ))}
              </div>
            ) : (
              <p className="mt-5 text-[15px] text-text-2">
                Everything the policy says they collect is in your export.
              </p>
            )}
            {foundPolicy.length > 0 && (
              <details className="mt-5">
                <summary className="cursor-pointer text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink">
                  Show the {foundPolicy.length} policy items we found
                </summary>
                <ul className="mt-4 space-y-2">
                  {foundPolicy.map((check) => (
                    <li
                      key={check.id}
                      className="flex items-start gap-3 text-[15px] text-text-2"
                    >
                      <StatusSquare status="found" />
                      <span>
                        {check.label} ({check.section}) — {check.evidence}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <div className="mt-5 rounded-table border border-border bg-surface p-6">
            <p className="text-[15px] leading-relaxed text-text-2">
              We couldn&rsquo;t read {report.company}&rsquo;s privacy policy.
              Paste the link to try again.
            </p>
            <label
              htmlFor="policy-retry"
              className="mt-4 block text-sm font-medium text-ink"
            >
              Privacy policy link
            </label>
            <input
              id="policy-retry"
              type="url"
              value={policyUrl}
              onChange={(e) => setPolicyUrl(e.target.value)}
              placeholder="https://example.com/privacy"
              inputMode="url"
              className="mt-2 w-full max-w-[560px] rounded-input border border-border-strong bg-surface px-3.5 py-3 text-[15px] text-ink placeholder:text-muted"
            />
            <p className="mt-3 text-[13px] text-muted">
              To retry with this link, upload the export again from the home
              page — the files from this check were deleted when it ended.
            </p>
            <Link
              href="/"
              className="no-print mt-4 inline-flex min-h-11 items-center rounded-btn border border-border-strong bg-transparent px-4 text-sm font-medium text-ink hover:bg-surface-2"
            >
              Upload the export again
            </Link>
          </div>
        )}
      </section>

      {/* Holdings */}
      <section aria-labelledby="holdings-heading" className="mt-10">
        <h2
          id="holdings-heading"
          className="font-display text-[26px] font-semibold leading-[1.2] tracking-[-0.01em] text-ink"
        >
          What {report.company} holds about you
        </h2>
        <p className="mt-2 font-mono text-[12px] text-muted">
          {report.export.fileCount} files ·{" "}
          {(report.export.sizeBytes / (1024 * 1024)).toFixed(1)} MB ·{" "}
          {report.export.folders} folders
        </p>
        <div className="mt-5 grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
          {report.holdings.map((holding) => (
            <HoldingTile key={holding.label} holding={holding} />
          ))}
        </div>
      </section>

      {/* Phone: sticky bottom bar (spec §10.5 screen 5). */}
      <div
        aria-hidden="true"
        className="h-20 sm:hidden"
      />
      <div className="no-print fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface px-5 py-3 sm:hidden">
        <div className="flex items-center gap-4">
          {allFound ? (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-btn bg-ink px-4 font-display text-[16px] font-semibold text-on-ink hover:bg-btn-hover"
            >
              Download report
            </button>
          ) : (
            <Link
              href={`/report/${jobId}/letter`}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-btn bg-ink px-4 font-display text-[16px] font-semibold text-on-ink hover:bg-btn-hover"
            >
              Draft follow-up request
            </Link>
          )}
          <a
            href="#article15-heading"
            className="text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink"
          >
            See full report
          </a>
        </div>
      </div>
    </div>
  );
}

export default function ReportPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-content px-5 py-14 sm:px-10" aria-busy="true">
          <div className="h-4 w-32 rounded-table bg-divider" />
          <div className="mt-6 h-10 w-2/3 rounded-table bg-divider" />
          <div className="mt-10 h-64 rounded-card bg-divider" />
        </div>
      }
    >
      <ReportContent params={params} />
    </Suspense>
  );
}

function ReportContent({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = use(params);
  return <ReportClient jobId={jobId} />;
}
