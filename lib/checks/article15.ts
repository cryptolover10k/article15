// lib/checks/article15.ts — deterministic Article 15 checks (spec §5.1).
//
// The LLM (and the deterministic cover-letter scan in
// lib/checks/reply-signals.ts) gathers evidence; THESE rules decide the
// status, so results are reproducible and judges can read the logic.
// An LLM's claimed status is never trusted: every rule below re-derives
// it from structured signals. The agent's record_evidence calls may
// supply the evidence *wording* (via `overrides`), never the status.

import type { Article15Check } from "@/lib/report";

export interface Article15Inputs {
  /** Machine-readable data files in the export (from the inventory). */
  machineReadableFiles: number;
  fileCount: number;
  categoryCount: number;
  purposesStated: boolean;
  categoriesListed: boolean;
  recipientsNamed: boolean;
  recipientsCategoriesSpecific: boolean;
  recipientsVagueOnly: boolean;
  /** The vague phrase quoted, e.g. "trusted partners". */
  recipientsVaguePhrase?: string;
  /** The reply explicitly says data is shared with no one. That answers
   *  Art. 15(1)(c) — recipients: none — unless vague sharing is also
   *  mentioned, in which case the vague mention wins. */
  recipientsNoneStated?: boolean;
  retentionStated: boolean;
  sourceStated: boolean;
  /** Inferred or third-party data is present (taste profile, ad interests). */
  inferredOrThirdPartyPresent: boolean;
  automatedStated: boolean;
  automatedLogicExplained: boolean;
  /** A profile/inferences file exists in the export. */
  inferencesPresent: boolean;
  inferenceCount?: number;
  rightsRectify: boolean;
  rightsErase: boolean;
  rightsRestrict: boolean;
  rightsObject: boolean;
  rightsComplain: boolean;
  transfersMentioned: boolean;
  transfersSafeguardsStated: boolean;
}

const LABELS: Record<string, { label: string; basis: string }> = {
  copy: { label: "A copy of your data", basis: "Art. 15(3)" },
  purposes: { label: "Why they use it", basis: "Art. 15(1)(a)" },
  categories: { label: "What kinds of data they hold", basis: "Art. 15(1)(b)" },
  recipients: { label: "Who they share it with", basis: "Art. 15(1)(c)" },
  retention: { label: "How long they keep it", basis: "Art. 15(1)(d)" },
  source: {
    label: "Where they got data you didn’t give",
    basis: "Art. 15(1)(g)",
  },
  automated: {
    label: "Automated decisions or profiling",
    basis: "Art. 15(1)(h)",
  },
  rights: {
    label: "Your rights, including to complain",
    basis: "Art. 15(1)(e)–(f)",
  },
  transfers: { label: "Transfers to other countries", basis: "Art. 15(2)" },
};

export interface CheckEvidenceOverride {
  evidence?: Partial<Record<string, string>>;
  files?: Partial<Record<string, string[]>>;
}

export function evaluateArticle15(
  inputs: Article15Inputs,
  overrides: CheckEvidenceOverride = {},
): Article15Check[] {
  const rows: Article15Check[] = [];
  const add = (
    id: string,
    status: Article15Check["status"],
    evidence: string,
  ): void => {
    rows.push({
      id,
      label: LABELS[id].label,
      basis: LABELS[id].basis,
      status,
      evidence: overrides.evidence?.[id] ?? evidence,
      files: overrides.files?.[id] ?? [],
    });
  };

  add(
    "copy",
    inputs.machineReadableFiles >= 1 ? "found" : "missing",
    inputs.machineReadableFiles >= 1
      ? `${inputs.fileCount} files in ${inputs.categoryCount} categories`
      : "No machine-readable data files in the export",
  );

  add(
    "purposes",
    inputs.purposesStated ? "found" : "missing",
    inputs.purposesStated
      ? "Purposes stated in the reply"
      : "The reply does not say why your data is used",
  );

  add(
    "categories",
    inputs.categoriesListed ? "found" : "missing",
    inputs.categoriesListed
      ? "Categories of data listed in the reply"
      : "The reply does not list what kinds of data it holds",
  );

  if (inputs.recipientsNamed || inputs.recipientsCategoriesSpecific) {
    add(
      "recipients",
      "found",
      "Recipients, or categories of recipients, are named in the reply",
    );
  } else if (inputs.recipientsVagueOnly) {
    add(
      "recipients",
      "missing",
      `Mentions “${inputs.recipientsVaguePhrase ?? "partners"}” but names no recipients or types of recipient`,
    );
  } else if (inputs.recipientsNoneStated) {
    // "We share your data with no one" is an answer to Art. 15(1)(c),
    // not a gap: the recipients are none. The evidence says what was
    // claimed rather than pretending someone was named.
    add(
      "recipients",
      "found",
      "The reply states your data is not shared with anyone",
    );
  } else {
    add(
      "recipients",
      "missing",
      "The reply does not say who your data is shared with",
    );
  }

  add(
    "retention",
    inputs.retentionStated ? "found" : "missing",
    inputs.retentionStated
      ? "A retention period, or the criteria used to set it, is stated in the reply"
      : "The reply gives no retention period and no criteria for deciding one",
  );

  if (inputs.sourceStated) {
    add(
      "source",
      "found",
      "The reply states where data you didn’t provide came from",
    );
  } else if (inputs.inferredOrThirdPartyPresent) {
    add(
      "source",
      "unclear",
      "Data you didn’t provide (inferred traits, ad interests) is present, but the reply does not say where it came from",
    );
  } else {
    // Nothing in the export came from anyone but the user, so there is
    // no source to state: Art. 15(1)(g) only covers data not collected
    // from the data subject.
    add(
      "source",
      "found",
      "No data you didn’t provide was found in the export, so no source needed to be stated",
    );
  }

  if (inputs.inferencesPresent && !inputs.automatedStated) {
    const count = inputs.inferenceCount
      ? ` with ${inputs.inferenceCount} traits`
      : "";
    add(
      "automated",
      "missing",
      `A taste profile${count} exists, but the reply does not explain the profiling`,
    );
  } else if (
    inputs.automatedStated &&
    (!inputs.inferencesPresent || inputs.automatedLogicExplained)
  ) {
    add(
      "automated",
      "found",
      "The reply states whether automated decision-making or profiling is used, and explains the logic where it applies",
    );
  } else if (
    inputs.automatedStated &&
    inputs.inferencesPresent &&
    !inputs.automatedLogicExplained
  ) {
    add(
      "automated",
      "missing",
      "The reply says profiling is used but does not explain the logic involved",
    );
  } else {
    add(
      "automated",
      "unclear",
      "The reply does not say whether automated decisions or profiling are used, and no profiles were found to confirm it either way",
    );
  }

  const rightsPresent: string[] = [];
  const rightsMissing: string[] = [];
  (
    [
      ["rectification", inputs.rightsRectify],
      ["erasure", inputs.rightsErase],
      ["restriction", inputs.rightsRestrict],
      ["objection", inputs.rightsObject],
      ["complaint to a supervisory authority", inputs.rightsComplain],
    ] as const
  ).forEach(([name, present]) => {
    if (present) rightsPresent.push(name);
    else rightsMissing.push(name);
  });
  add(
    "rights",
    rightsMissing.length === 0 ? "found" : "missing",
    rightsMissing.length === 0
      ? "Mentions the rights to rectify, erase, restrict and object, and the right to complain to a supervisory authority"
      : `Mentions ${rightsPresent.join(", ") || "none of the rights"} but not ${rightsMissing.join(", ")}`,
  );

  // Optional extra row (spec §5.1): only when the reply itself gives
  // evidence of transfers to other countries.
  if (inputs.transfersMentioned) {
    add(
      "transfers",
      inputs.transfersSafeguardsStated ? "found" : "missing",
      inputs.transfersSafeguardsStated
        ? "The reply states the safeguards for transfers to third countries"
        : "The reply mentions transfers to other countries but does not state the safeguards",
    );
  }

  return rows;
}
