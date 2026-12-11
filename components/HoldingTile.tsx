// components/HoldingTile.tsx — one "what they hold" item (spec §10.4,
// §10.5 screen 3). Big number + label; expands to show up to 3
// redacted examples and the source file. Examples are redacted by
// default (spec §7) with a client-side Show toggle.

"use client";

import { useState } from "react";
import type { Holding } from "@/lib/report";
import { redactExample } from "@/lib/redact";

export function HoldingTile({ holding }: { holding: Holding }) {
  const [open, setOpen] = useState(false);
  const [showExamples, setShowExamples] = useState(false);
  const examples = holding.examples ?? [];

  return (
    <div className="rounded-table border border-border bg-surface p-6">
      <p className="font-display text-[30px] font-semibold leading-none text-ink">
        {holding.count.toLocaleString("en-US")}
      </p>
      <p className="mt-2 text-[15px] leading-snug text-text-2">
        {holding.label}
      </p>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mt-4 min-h-11 text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink"
      >
        {open ? "Hide details" : "See details"}
      </button>
      {open && (
        <div className="mt-2 border-t border-divider pt-4">
          <p className="font-mono text-[12px] leading-relaxed text-muted">
            Source: {holding.files.join(", ")}
          </p>
          {holding.parsedBy && (
            <p className="mt-1 font-mono text-[12px] leading-relaxed text-muted">
              Parsed by {holding.parsedBy}
            </p>
          )}
          {examples.length > 0 ? (
            <>
              <ul className="mt-3 space-y-1 text-sm text-text-2">
                {examples.map((example, i) => (
                  <li key={i} className="break-words">
                    {showExamples ? example : redactExample(example)}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setShowExamples(!showExamples)}
                aria-pressed={showExamples}
                className="mt-3 min-h-11 text-sm font-medium text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink"
              >
                {showExamples ? "Hide examples" : "Show examples"}
              </button>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">No examples.</p>
          )}
        </div>
      )}
    </div>
  );
}
