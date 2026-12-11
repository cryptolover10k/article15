// app/check/[jobId]/page.tsx — Screen 2 · Checking (spec §10.5).
//
// Shows the 5 pipeline steps, a progress bar, and the live sandbox
// log over SSE. On `done` it auto-navigates to the report. In
// Milestone 2 only step 1 (Unpack) runs; steps 2–5 stay pending and
// the report page says so honestly.

"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Report } from "@/lib/report";
import { saveReportForJob, loadReportForJob } from "@/lib/client-report";
import { StepList, type StepItem } from "@/components/StepList";
import { SandboxLog, type LogEntry } from "@/components/SandboxLog";

interface JobSummary {
  jobId: string;
  company: string;
  status: string;
  fileCount: number;
  error?: string;
}

function CheckClient({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [company, setCompany] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [progress, setProgress] = useState(0);
  const [stepLabel, setStepLabel] = useState("Unpacking your export in a sandbox");
  const [stepDetail, setStepDetail] = useState("Starting…");
  // Live label/detail per step, from the SSE step events (steps 2–5
  // arrive in Milestone 3; before their event, the static text stands).
  const [stepMeta, setStepMeta] = useState<
    Record<number, { label: string; detail: string }>
  >({});
  const [fileCount, setFileCount] = useState(0);
  const [logEntries, setLogEntries] = useState<LogEntry[]>([]);
  const seenSeqs = useRef(new Set<number>());
  const sawEventRef = useRef(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    async function init() {
      // The summary fetch can 404 on serverless even while the job is
      // alive: the job lives in the memory of the instance that runs
      // it, and this fetch may land on another one. Do not give up on
      // a miss — open the SSE stream below, which reaches the warm
      // instance, and let the watchdog decide.
      let summary: JobSummary | null = null;
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        if (res.ok) {
          summary = (await res.json()) as JobSummary;
        }
      } catch {
        // Same as a miss: fall through to the stream.
      }
      if (!alive) return;
      if (summary) {
        setCompany(summary.company);
        setFileCount(summary.fileCount);
        if (summary.status === "done") {
          router.push(`/report/${jobId}`);
          return;
        }
        if (summary.status === "error") {
          setError(summary.error ?? "The check failed.");
          return;
        }
        if (summary.status === "cancelled") {
          setCancelled(true);
          return;
        }
      }

      const es = new EventSource(`/api/jobs/${jobId}/events`);
      eventSourceRef.current = es;
      // Watchdog: the stream normally replays history within a second
      // of connecting. If no event arrives within 12 s it is not
      // reaching the job (wrong serverless instance). Before showing
      // not-found, check whether this tab already saved the finished
      // report — revisiting /check after a done run should land on the
      // report, not an expired error.
      watchdog = setTimeout(() => {
        if (alive && !sawEventRef.current) {
          es.close();
          if (loadReportForJob(jobId)) {
            router.push(`/report/${jobId}`);
          } else {
            setNotFound(true);
          }
        }
      }, 12_000);
      es.onmessage = (ev) => {
        let event: {
          seq: number;
          type: string;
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
          fileCount?: number;
          report?: Report;
        };
        try {
          event = JSON.parse(ev.data) as typeof event;
        } catch {
          return;
        }
        if (seenSeqs.current.has(event.seq)) return;
        seenSeqs.current.add(event.seq);
        sawEventRef.current = true;
        if (event.type === "step") {
          setCurrentStep(event.step ?? 1);
          setProgress(event.progress ?? 0);
          if (event.label) setStepLabel(event.label);
          if (event.detail) setStepDetail(event.detail);
          if (event.step) {
            setStepMeta((prev) => ({
              ...prev,
              [event.step as number]: {
                label: event.label ?? "",
                detail: event.detail ?? "",
              },
            }));
          }
          setLogEntries((prev) => [
            ...prev,
            {
              seq: event.seq,
              kind: "step",
              verb: "step",
              target: `Step ${event.step ?? 1} of ${event.of ?? 5}`,
              result: event.label ?? "",
            },
          ]);
        } else if (event.type === "log") {
          setLogEntries((prev) => [
            ...prev,
            {
              seq: event.seq,
              kind: "log",
              verb: event.verb,
              target: event.target,
              result: event.result,
            },
          ]);
        } else if (event.type === "agent_parser") {
          setLogEntries((prev) => [
            ...prev,
            {
              seq: event.seq,
              kind: "agent_parser",
              script: event.script,
              result: event.result,
            },
          ]);
        } else if (event.type === "report") {
          // The report rides the stream so the report page does not
          // have to win the per-instance lottery (see lib/jobs.ts).
          if (event.report) {
            saveReportForJob(jobId, event.report);
            setCompany(event.report.company);
          }
        } else if (event.type === "error") {
          finishedRef.current = true;
          es.close();
          setError(event.message ?? "The check failed.");
        } else if (event.type === "done") {
          finishedRef.current = true;
          es.close();
          if (typeof event.fileCount === "number") setFileCount(event.fileCount);
          router.push(`/report/${jobId}`);
        }
      };
      es.onerror = () => {
        // A clean close after a terminal event also fires onerror;
        // ignore it. Otherwise EventSource reconnects on its own and
        // the server replays the event history (de-duplicated by seq).
        if (finishedRef.current) es.close();
      };
    }

    void init();
    return () => {
      alive = false;
      if (watchdog) clearTimeout(watchdog);
      eventSourceRef.current?.close();
    };
  }, [jobId, router]);

  async function cancel() {
    if (cancelling) return;
    setCancelling(true);
    eventSourceRef.current?.close();
    finishedRef.current = true;
    try {
      await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
    } catch {
      // The job may already be gone; the cancelled state stands either way.
    }
    setCancelled(true);
  }

  const stepState = (n: number): StepItem["state"] =>
    currentStep > n ? "done" : currentStep === n ? "current" : "pending";
  const liveLabel = (n: number, fallback: string) =>
    stepMeta[n]?.label || fallback;
  const liveDetail = (n: number, fallback: string) =>
    stepMeta[n]?.detail || fallback;
  const steps: StepItem[] = [
    {
      label:
        fileCount > 0
          ? `Unpacked ${fileCount} files in a sandbox`
          : stepLabel,
      detail: stepDetail,
      state: stepState(1),
    },
    {
      label: liveLabel(2, "Sorted your data into categories"),
      detail: liveDetail(2, "Starts after unpacking."),
      state: stepState(2),
    },
    {
      label: liveLabel(
        3,
        `Reading ${company || "the company"}’s privacy policy`,
      ),
      detail: liveDetail(3, "Starts after sorting."),
      state: stepState(3),
    },
    {
      label: liveLabel(4, "Comparing the policy with your export"),
      detail: liveDetail(4, "Starts after reading the policy."),
      state: stepState(4),
    },
    {
      label: liveLabel(5, "Checking the Article 15 information"),
      detail: liveDetail(5, "Starts after the comparison."),
      state: stepState(5),
    },
  ];

  if (notFound) {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10">
        <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
          We couldn&rsquo;t find this check
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          It may have expired — reports are deleted after 30 minutes to
          protect your data. Run the check again.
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

  if (cancelled) {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10">
        <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
          Check cancelled
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          Your files were deleted. Nothing was sent anywhere.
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

  if (error) {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10">
        <h1 className="font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
          The check didn&rsquo;t finish
        </h1>
        <p role="alert" className="mt-4 max-w-[560px] text-[15px] font-medium leading-relaxed text-missing-text">
          {error}
        </p>
        <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          Your export was not kept. Try again, or try the sample export.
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

  return (
    <div className="mx-auto max-w-content px-5 py-10 sm:px-10 sm:py-14">
      <p className="font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
        Step {Math.max(currentStep, 1)} of 5
      </p>
      <h1 className="mt-4 font-display text-[40px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink">
        {company ? `Checking ${company}’s export` : "Checking your export"}
      </h1>

      <div
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Check progress"
        className="mt-6 h-2 w-full overflow-hidden rounded-full bg-divider"
      >
        <div
          className="h-full rounded-full bg-ink transition-[width] duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-2 lg:gap-14">
        <div>
          <StepList steps={steps} />
          <p className="mt-10 text-sm text-muted">
            Your files are deleted when the check ends.
          </p>
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={cancelling}
            className="mt-4 inline-flex min-h-11 items-center rounded-btn border border-border-strong bg-transparent px-4 text-sm font-medium text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cancelling ? "Cancelling…" : "Cancel and delete files"}
          </button>
        </div>
        <SandboxLog entries={logEntries} />
      </div>
    </div>
  );
}

export default function CheckPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-content px-5 py-14 sm:px-10" aria-busy="true">
          <div className="h-4 w-24 rounded-table bg-divider" />
          <div className="mt-6 h-10 w-2/3 rounded-table bg-divider" />
          <div className="mt-10 h-64 rounded-card bg-divider" />
        </div>
      }
    >
      <CheckContent params={params} />
    </Suspense>
  );
}

function CheckContent({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = use(params);
  return <CheckClient jobId={jobId} />;
}
