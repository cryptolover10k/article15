"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  maxUploadBytes,
  maxUploadLabel,
} from "@/lib/upload-limits";

/** Companies whose privacy policy we already know how to find, so we do
 *  not need to ask the user for a link. Everything else shows the
 *  "Privacy policy link" field (spec §10.5 screen 1). */
const KNOWN_COMPANIES = [
  "spotify",
  "instagram",
  "google",
  "tunewave",
  "meta",
  "facebook",
  "youtube",
  "apple",
  "amazon",
  "netflix",
];

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function validateFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".zip")) {
    return "That file isn't a .zip we can open safely. We can only open .zip exports.";
  }
  if (file.size > maxUploadBytes()) {
    return `That file isn't a .zip we can open safely. Exports must be ${maxUploadLabel()} or smaller.`;
  }
  return null;
}

/** Upload form, spec §10.5 screen 1. Submits to POST /api/jobs and
 *  navigates to /check/[jobId]; progress arrives over SSE there. */
export function UploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [company, setCompany] = useState("");
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [law, setLaw] = useState("gdpr");
  const [policyUrl, setPolicyUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);

  const companyKnown =
    company.trim().length > 0 &&
    KNOWN_COMPANIES.some((known) =>
      company.trim().toLowerCase().includes(known),
    );

  function pickFile(next: File | null) {
    if (!next) return;
    const error = validateFile(next);
    setFileError(error);
    setFile(error ? null : next);
  }

  /** POST a job and navigate to its Checking screen. A 409 means a
   *  check is already running for this browser session — go to it. */
  async function startJob(form: FormData): Promise<void> {
    setSubmitting(true);
    setFileError(null);
    setSampleError(null);
    try {
      const res = await fetch("/api/jobs", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as {
        jobId?: string;
        error?: string;
      };
      if (res.status === 409 && data.jobId) {
        router.push(`/check/${data.jobId}`);
        return;
      }
      if (!res.ok || !data.jobId) {
        const message =
          data.error ?? "Something went wrong uploading your export.";
        if (form.get("sample") === "true") setSampleError(message);
        else setFileError(message);
        return;
      }
      router.push(`/check/${data.jobId}`);
    } catch {
      const message =
        "Could not reach the server. Check your connection and try again.";
      if (form.get("sample") === "true") setSampleError(message);
      else setFileError(message);
    } finally {
      setSubmitting(false);
    }
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!file || submitting) return;
    if (!company.trim()) {
      setCompanyError("Tell us which company sent the export.");
      return;
    }
    setCompanyError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("company", company.trim());
    form.append("law", law);
    if (policyUrl.trim()) form.append("policyUrl", policyUrl.trim());
    void startJob(form);
  }

  function runSample() {
    if (submitting) return;
    const form = new FormData();
    form.append("sample", "true");
    form.append("company", "Tunewave");
    form.append("law", "gdpr");
    void startJob(form);
  }

  const inputCls =
    "w-full rounded-input border border-border-strong bg-surface px-3.5 py-3 text-[15px] text-ink placeholder:text-muted";

  return (
    <form onSubmit={onSubmit} noValidate>
      {/* Drop zone — <label> wrapping a visually hidden input (spec §10.4). */}
      <label
        htmlFor="export-file"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          pickFile(e.dataTransfer.files?.[0] ?? null);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-card border border-dashed px-6 py-10 text-center transition-colors ${
          dragOver
            ? "border-ink bg-surface"
            : "border-border-strong bg-surface-2"
        }`}
      >
        <input
          ref={inputRef}
          id="export-file"
          type="file"
          accept=".zip"
          className="sr-only"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-muted"
          aria-hidden="true"
        >
          <path d="M12 16V4m0 0 4 4m-4-4L4 4" />
          <path d="M4 16v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
        </svg>
        {file ? (
          <>
            <span className="mt-4 font-display text-[19px] font-semibold text-ink">
              {file.name}
            </span>
            <span className="mt-1 font-mono text-[13px] text-muted">
              {formatSize(file.size)} · ready to check
            </span>
            <span className="mt-4 inline-flex min-h-11 items-center rounded-btn border border-border-strong px-4 text-sm font-medium text-ink">
              Choose a different file
            </span>
          </>
        ) : (
          <>
            <span className="mt-4 font-display text-[19px] font-semibold text-ink">
              Drop your data export here
            </span>
            <span className="mt-1 text-sm text-muted">
              A .zip up to {maxUploadLabel()} · Google Takeout, Instagram,
              Spotify, or any company&rsquo;s export
            </span>
            <span className="mt-4 inline-flex min-h-11 items-center rounded-btn border border-border-strong px-4 text-sm font-medium text-ink">
              Choose file
            </span>
          </>
        )}
      </label>
      {fileError && (
        <p role="alert" className="mt-3 text-sm font-medium text-missing-text">
          {fileError}
        </p>
      )}

      {/* Company */}
      <div className="mt-8">
        <label htmlFor="company" className="block text-sm font-medium text-ink">
          Which company sent it?
        </label>
        <input
          id="company"
          type="text"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder="e.g. Tunewave"
          autoComplete="organization"
          className={`${inputCls} mt-2`}
        />
        <p className="mt-2 text-[13px] text-muted">
          We&rsquo;ll read their current privacy policy.
        </p>
        {companyError && (
          <p role="alert" className="mt-2 text-sm font-medium text-missing-text">
            {companyError}
          </p>
        )}
      </div>

      {/* Law */}
      <div className="mt-6">
        <label htmlFor="law" className="block text-sm font-medium text-ink">
          Which law applies?
        </label>
        <select
          id="law"
          value={law}
          onChange={(e) => setLaw(e.target.value)}
          className={`${inputCls} mt-2`}
        >
          <option value="gdpr">GDPR (EU)</option>
          <option value="ukgdpr">UK GDPR</option>
          <option value="ccpa">CCPA (California)</option>
          <option value="unsure">Not sure — help me pick</option>
        </select>
        <p className="mt-2 text-[13px] text-muted">
          Based on where you live, not the company.
        </p>
      </div>

      {/* Privacy policy link — only when the company isn't recognised. */}
      {company.trim().length > 0 && !companyKnown && (
        <div className="mt-6">
          <label htmlFor="policy-url" className="block text-sm font-medium text-ink">
            Privacy policy link
          </label>
          <input
            id="policy-url"
            type="url"
            value={policyUrl}
            onChange={(e) => setPolicyUrl(e.target.value)}
            placeholder="https://example.com/privacy"
            inputMode="url"
            className={`${inputCls} mt-2`}
          />
          <p className="mt-2 text-[13px] text-muted">
            We couldn&rsquo;t find this company&rsquo;s policy — paste the link
            so we can compare it with your export.
          </p>
        </div>
      )}

      {/* Primary action */}
      <div className="mt-8">
        <button
          type="submit"
          disabled={!file || submitting}
          className="flex min-h-12 w-full items-center justify-center rounded-btn bg-ink px-6 font-display text-[17px] font-semibold text-on-ink transition-colors hover:bg-btn-hover disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          {submitting ? "Uploading…" : "Check my export"} <span aria-hidden="true" className="ml-2">→</span>
        </button>
        <p className="mt-3 text-[13px] text-muted">
          Takes about a minute for a typical export.
        </p>
      </div>

      {/* Trust row — verbatim, spec §10.5 screen 1. */}
      <ul id="privacy" className="mt-10 flex flex-col gap-3 border-t border-divider pt-6 text-sm text-text-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
        <li className="flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted" aria-hidden="true">
            <path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          Opened in a throwaway sandbox
        </li>
        <li className="flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted" aria-hidden="true">
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
          Deleted when you close the report
        </li>
        <li className="flex items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted" aria-hidden="true">
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="m3 7 9 6 9-6M4 4l16 16" />
          </svg>
          We never contact companies for you
        </li>
      </ul>

      {/* Sample export — runs the Tunewave seed through POST /api/jobs. */}
      <div className="mt-8">
        <button
          type="button"
          onClick={runSample}
          disabled={submitting}
          className="text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? "Starting the sample check…" : "Try it with a sample export"}
        </button>
        {sampleError && (
          <p role="alert" className="mt-2 text-sm font-medium text-missing-text">
            {sampleError}
          </p>
        )}
      </div>
    </form>
  );
}
