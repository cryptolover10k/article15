// components/MissingCard.tsx — one policy item the export doesn't have
// (spec §10.4, §10.5 screen 3). Orange 3 px top border, title, policy
// quote with section, and "Not in any of the N files" in missing-text.

import type { PolicyCheck } from "@/lib/report";

export function MissingCard({ check }: { check: PolicyCheck }) {
  return (
    <article className="rounded-table border border-border border-t-[3px] border-t-missing bg-surface p-6">
      <h3 className="font-display text-[19px] font-semibold leading-snug text-ink">
        {check.label}
      </h3>
      <p className="mt-2 text-sm text-muted">
        Privacy policy {check.section}
      </p>
      <blockquote className="mt-3 border-l-2 border-divider pl-3 text-[15px] italic leading-relaxed text-text-2">
        &ldquo;{check.quote}&rdquo;
      </blockquote>
      <p className="mt-4 text-sm font-semibold text-missing-text">
        {check.evidence}
      </p>
    </article>
  );
}
