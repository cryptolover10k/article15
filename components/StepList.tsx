// components/StepList.tsx — the 5 pipeline steps (spec §10.4).
//
// done = solid ink rounded square with a check; current = ink outline
// with a small solid centre; pending = grey outline. Each step has a
// muted detail line. The current step's label is aria-live polite
// (spec §10.7).

export type StepState = "done" | "current" | "pending";

export interface StepItem {
  label: string;
  detail: string;
  state: StepState;
}

function StepMark({ state }: { state: StepState }) {
  if (state === "done") {
    return (
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-square bg-ink"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--on-ink)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 13 4 4L19 7" />
        </svg>
      </span>
    );
  }
  if (state === "current") {
    return (
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-square border-2 border-ink bg-transparent"
      >
        <span className="h-2 w-2 rounded-full bg-ink" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="h-6 w-6 shrink-0 rounded-square border-2 border-border-strong bg-transparent"
    />
  );
}

export function StepList({ steps }: { steps: StepItem[] }) {
  return (
    <ol className="space-y-5">
      {steps.map((step, i) => (
        <li key={step.label} className="flex items-start gap-4">
          <StepMark state={step.state} />
          <div>
            <p
              className={`text-[15px] font-medium leading-snug ${
                step.state === "pending" ? "text-muted" : "text-ink"
              }`}
              aria-live={step.state === "current" ? "polite" : undefined}
            >
              <span className="sr-only">{`Step ${i + 1} of ${steps.length}: `}</span>
              {step.label}
              {step.state === "current" && (
                <span className="sr-only"> (in progress)</span>
              )}
              {step.state === "done" && <span className="sr-only"> (done)</span>}
            </p>
            <p className="mt-1 text-[13px] leading-snug text-muted">
              {step.detail}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
