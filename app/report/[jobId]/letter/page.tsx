// app/report/[jobId]/letter/page.tsx — Screen 4 · Follow-up letter
// (spec §9, §10.5 screen 4).
//
// The letter is built client-side from the report with the same pure
// template the API uses (lib/letter/template.ts), so tone, checkboxes
// and details re-render it live. Editing the body by hand stops the
// live re-render and shows "You edited the letter — reapply template?".
// Nothing is sent anywhere: copy, mailto: or download (spec §7).

"use client";

import { Suspense, use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Report } from "@/lib/report";
import { loadReportForJob } from "@/lib/client-report";
import {
  buildLetter,
  letterItems,
  mailtoHref,
  replyDueDate,
  type LetterItem,
  type LetterTone,
} from "@/lib/letter/template";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; report: Report }
  | { kind: "not-found" }
  | { kind: "not-ready"; message: string }
  | { kind: "error"; message: string };

function LetterClient({ jobId }: { jobId: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [tone, setTone] = useState<LetterTone>("neutral");
  const [included, setIncluded] = useState<string[] | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [requestDate, setRequestDate] = useState("");
  const [replyDate, setReplyDate] = useState("");
  const [edited, setEdited] = useState(false);
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      // Same sessionStorage-first load as the report page: the API can
      // 404 on serverless when it lands on another instance than the
      // one that ran the job (lib/client-report.ts).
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

  const report =
    state.kind === "ready" ? state.report : null;
  const allItems: LetterItem[] = useMemo(
    () => (report ? letterItems(report) : []),
    [report],
  );

  // Default: every missing item is included in the letter.
  useEffect(() => {
    if (report && included === null) {
      setIncluded(allItems.map((item) => item.id));
    }
  }, [report, included, allItems]);

  const template = useMemo(() => {
    if (!report) return null;
    return buildLetter(report, {
      tone,
      include: included ?? undefined,
      name: name || undefined,
      email: email || undefined,
      requestDate: requestDate || undefined,
      replyDate: replyDate || undefined,
    });
  }, [report, tone, included, name, email, requestDate, replyDate]);

  // Live re-render while the user hasn't edited the body by hand.
  useEffect(() => {
    if (template && !edited) {
      setBody(template.body);
      setSubject(template.subject);
    }
  }, [template, edited]);

  if (state.kind === "loading") {
    return (
      <div className="mx-auto max-w-content px-5 py-14 sm:px-10" aria-busy="true">
        <div className="h-4 w-32 rounded-table bg-divider" />
        <div className="mt-6 h-10 w-2/3 rounded-table bg-divider" />
        <div className="mt-10 h-96 rounded-card bg-divider" />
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
          The letter isn&rsquo;t ready
        </h1>
        <p className="mt-4 max-w-[560px] text-[15px] leading-relaxed text-text-2">
          {state.message}
        </p>
        <Link
          href={`/report/${jobId}`}
          className="mt-8 inline-flex min-h-12 items-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
        >
          Back to the report
        </Link>
      </div>
    );
  }

  if (!report || !template) return null;

  const allFound = allItems.length === 0;
  const includedCount = included?.length ?? allItems.length;
  const mailto = mailtoHref({
    to: template.to,
    subject,
    body,
  });

  function toggleIncluded(id: string, on: boolean) {
    setIncluded((prev) => {
      const base = prev ?? allItems.map((item) => item.id);
      return on ? [...base, id] : base.filter((item) => item !== id);
    });
  }

  function reapplyTemplate() {
    setEdited(false);
    setBody(template!.body);
    setSubject(template!.subject);
  }

  async function copyLetter() {
    const text = `To: ${template!.to}\nSubject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API unavailable (old browser / non-secure context):
      // fall back to a selected textarea.
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function downloadLetter() {
    const text = `To: ${template!.to}\nSubject: ${subject}\n\n${body}`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `article15-follow-up-${(report?.company ?? "export").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const inputCls =
    "w-full rounded-input border border-border-strong bg-surface px-3.5 py-3 text-[15px] text-ink placeholder:text-muted";

  return (
    <div className="mx-auto max-w-content px-5 py-10 sm:px-10 sm:py-14">
      <Link
        href={`/report/${jobId}`}
        className="inline-flex min-h-11 items-center text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink"
      >
        ← Back to report
      </Link>

      <h1 className="mt-6 font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[40px]">
        Your follow-up request
      </h1>
      <p className="mt-3 max-w-[720px] text-[17px] leading-relaxed text-text-2">
        {allFound
          ? `${report.company}’s reply looks complete — there is nothing to ask for. You can still download the report.`
          : `Asks ${report.company} for the ${includedCount} missing ${includedCount === 1 ? "item" : "items"}. Edit anything, then send it from your own email.`}
      </p>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_340px] lg:gap-14">
        {/* Left: letter editor */}
        <div>
          <details className="rounded-table border border-border bg-surface p-5">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              Fill in details
            </summary>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="letter-name" className="block text-sm font-medium text-ink">
                  Your name
                </label>
                <input
                  id="letter-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  className={`${inputCls} mt-2`}
                />
              </div>
              <div>
                <label htmlFor="letter-email" className="block text-sm font-medium text-ink">
                  Account email
                </label>
                <input
                  id="letter-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className={`${inputCls} mt-2`}
                />
              </div>
              <div>
                <label htmlFor="letter-request-date" className="block text-sm font-medium text-ink">
                  Date of your request
                </label>
                <input
                  id="letter-request-date"
                  type="text"
                  value={requestDate}
                  onChange={(e) => setRequestDate(e.target.value)}
                  placeholder="e.g. 12 November 2026"
                  className={`${inputCls} mt-2`}
                />
              </div>
              <div>
                <label htmlFor="letter-reply-date" className="block text-sm font-medium text-ink">
                  Date of their reply
                </label>
                <input
                  id="letter-reply-date"
                  type="text"
                  value={replyDate}
                  onChange={(e) => setReplyDate(e.target.value)}
                  placeholder="e.g. 10 December 2026"
                  className={`${inputCls} mt-2`}
                />
              </div>
            </div>
            <p className="mt-4 text-[13px] text-muted">
              Dates you leave blank stay as placeholders in the letter —
              they are never guessed.
            </p>
          </details>

          {edited && (
            <div
              role="status"
              className="mt-5 flex flex-wrap items-center gap-3 rounded-table border border-border bg-surface-2 p-4"
            >
              <p className="flex-1 text-sm text-text-2">
                You edited the letter — reapply template?
              </p>
              <button
                type="button"
                onClick={reapplyTemplate}
                className="inline-flex min-h-11 items-center rounded-btn border border-border-strong bg-transparent px-4 text-sm font-medium text-ink hover:bg-surface"
              >
                Reapply template
              </button>
            </div>
          )}

          <div className="mt-6 overflow-hidden rounded-card border border-border bg-surface">
            <div className="grid gap-0 border-b border-divider sm:grid-cols-[72px_1fr]">
              <label
                htmlFor="letter-to"
                className="px-5 pb-1 pt-4 font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-muted sm:pb-4"
              >
                To
              </label>
              <p
                id="letter-to"
                className="px-5 pb-4 pt-1 font-mono text-[13px] text-ink sm:pb-4 sm:pt-4"
              >
                {template.to}
              </p>
            </div>
            <div className="grid gap-0 border-b border-divider sm:grid-cols-[72px_1fr]">
              <label
                htmlFor="letter-subject"
                className="px-5 pb-1 pt-4 font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-muted sm:pb-4"
              >
                Subject
              </label>
              <input
                id="letter-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full bg-transparent px-5 pb-4 pt-1 text-[15px] font-medium text-ink outline-none sm:pb-4 sm:pt-4"
              />
            </div>
            <label htmlFor="letter-body" className="sr-only">
              Letter body
            </label>
            <textarea
              id="letter-body"
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setEdited(true);
              }}
              rows={22}
              className="w-full resize-y bg-surface px-5 py-5 font-sans text-[15px] leading-[1.65] text-ink outline-none"
            />
          </div>
          <p className="mt-3 text-[13px] text-muted">
            Based on what {report.company} sent. Not legal advice.
          </p>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <section
            aria-labelledby="send-heading"
            className="rounded-card border border-border bg-surface p-6"
          >
            <h2
              id="send-heading"
              className="font-display text-[19px] font-semibold text-ink"
            >
              Send it yourself
            </h2>
            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => void copyLetter()}
                className="inline-flex min-h-12 items-center justify-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink hover:bg-btn-hover"
              >
                {copied ? "Copied" : "Copy letter"}
              </button>
              <a
                href={mailto.href}
                className="inline-flex min-h-12 items-center justify-center rounded-btn border border-border-strong bg-transparent px-6 font-display text-[17px] font-semibold text-ink hover:bg-surface-2"
              >
                Open in email app
              </a>
              <button
                type="button"
                onClick={downloadLetter}
                className="inline-flex min-h-12 items-center justify-center rounded-btn border border-border-strong bg-transparent px-6 font-display text-[17px] font-semibold text-ink hover:bg-surface-2"
              >
                Download as .txt
              </button>
            </div>
            {mailto.bodyTooLong && (
              <p role="status" className="mt-4 text-[13px] leading-relaxed text-muted">
                The letter is too long for an email link, so only the
                subject is in the link — copy the letter and paste it
                into your email instead.
              </p>
            )}
            <p className="mt-4 text-[13px] leading-relaxed text-muted">
              Article 15 never contacts {report.company} for you.
            </p>
          </section>

          <section
            aria-labelledby="tone-heading"
            className="rounded-card border border-border bg-surface p-6"
          >
            <h2
              id="tone-heading"
              className="font-display text-[19px] font-semibold text-ink"
            >
              Tone
            </h2>
            <div
              role="group"
              aria-label="Letter tone"
              className="mt-4 grid grid-cols-2 gap-1 rounded-input border border-border bg-divider p-1"
            >
              {(["neutral", "firm"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTone(value)}
                  aria-pressed={tone === value}
                  className={`min-h-11 rounded-[8px] text-sm font-medium capitalize ${
                    tone === value
                      ? "bg-surface text-ink shadow-sm"
                      : "bg-transparent text-muted hover:text-ink"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-muted">
              Firm adds that you may complain to the regulator.
            </p>
          </section>

          {allItems.length > 0 && (
            <section
              aria-labelledby="included-heading"
              className="rounded-card border border-border bg-surface p-6"
            >
              <h2
                id="included-heading"
                className="font-display text-[19px] font-semibold text-ink"
              >
                Included in the letter
              </h2>
              <ul className="mt-4 space-y-3">
                {allItems.map((item) => (
                  <li key={item.id} className="flex items-start gap-3">
                    <input
                      id={`include-${item.id}`}
                      type="checkbox"
                      checked={included?.includes(item.id) ?? true}
                      onChange={(e) =>
                        toggleIncluded(item.id, e.target.checked)
                      }
                      className="mt-1 h-[18px] w-[18px] shrink-0 accent-ink"
                    />
                    <label
                      htmlFor={`include-${item.id}`}
                      className="text-[15px] leading-snug text-text-2"
                    >
                      {item.label}
                    </label>
                  </li>
                ))}
              </ul>
              {includedCount === 0 && (
                <p role="status" className="mt-4 text-[13px] leading-relaxed text-muted">
                  Select at least one item to include in the letter.
                </p>
              )}
            </section>
          )}

          <section
            aria-label="Reply due"
            className="panel-bordered rounded-card bg-panel p-6 text-[#F7F6F2]"
          >
            <p className="font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-[#C4C9D0]">
              Reply due
            </p>
            <p className="mt-2 font-display text-[26px] font-semibold leading-tight">
              About {replyDueDate()}
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-[#C4C9D0]">
              One month from when they receive it, if you send it today.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function LetterPage({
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
          <div className="mt-10 h-96 rounded-card bg-divider" />
        </div>
      }
    >
      <LetterContent params={params} />
    </Suspense>
  );
}

function LetterContent({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = use(params);
  return <LetterClient jobId={jobId} />;
}
