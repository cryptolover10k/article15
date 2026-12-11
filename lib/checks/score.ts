// lib/checks/score.ts — score + headline (spec §5.3).
//
// total = 8 Article-15 rows + N policy rows (Tunewave: 8 + 8 = 16).
// All found → "looks complete"; any missing/unclear → "looks incomplete".

import type { Article15Check, PolicyCheck, ReportScore } from "@/lib/report";

export function scoreChecks(
  article15: Article15Check[],
  policyChecks: PolicyCheck[],
): ReportScore {
  const all = [...article15, ...policyChecks];
  const count = (status: string) =>
    all.filter((c) => c.status === status).length;
  return {
    found: count("found"),
    missing: count("missing"),
    unclear: count("unclear"),
    total: all.length,
  };
}

export function headline(company: string, score: ReportScore): string {
  return score.missing === 0 && score.unclear === 0
    ? `${company}’s reply looks complete`
    : `${company}’s reply looks incomplete`;
}

export function subline(score: ReportScore): string {
  const unclearWord =
    score.unclear === 1 ? "1 is unclear" : `${score.unclear} are unclear`;
  return `${score.found} of ${score.total} checks passed. ${score.missing} things look missing and ${unclearWord}.`;
}
