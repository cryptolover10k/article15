// lib/checks/policy.ts — policy-vs-export checks (spec §5.2).
//
// One row per data type the policy says it collects (cap 12). "Found"
// when a holding evidences it; otherwise "missing", with the policy
// section and quote as the evidence. The mapping from a policy item to
// holdings is a deterministic keyword table for the known
// Tunewave/Spotify-shaped layouts, with a generic word-overlap fallback
// for other companies.

import type { Holding, PolicyCheck } from "@/lib/report";
import type { PolicyItem } from "@/lib/policy/extract";

/** Keyword table: policy item id → patterns matched against a holding's
 *  label and file paths. Keyed by the ids produced by
 *  lib/policy/extract.ts. */
const POLICY_KEYWORDS: Record<string, RegExp[]> = {
  listening_history: [/streaminghistory/i, /listening/i],
  searches: [/searchqueries/i],
  playlists: [/playlists/i],
  payment_history: [/payments/i],
  ad_interests: [/ads_targeting/i, /ad[- ]?interest/i],
  device_identifiers: [/device/i, /identif/i],
  precise_location: [/location/i],
  voice_search_recordings: [/voice/i],
};

const STOPWORDS = new Set(["data", "your", "the", "and", "about", "you"]);

function significantWords(label: string): string[] {
  return label
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

export function matchPolicyItemToHoldings(
  item: PolicyItem,
  holdings: Holding[],
): Holding[] {
  const patterns = POLICY_KEYWORDS[item.id];
  const haystack = (h: Holding) => `${h.label} ${h.files.join(" ")}`;
  if (patterns) {
    return holdings.filter((h) =>
      patterns.some((re) => re.test(haystack(h))),
    );
  }
  // Generic fallback: a holding evidences the item when it contains at
  // least two significant words from the item's label.
  const words = significantWords(item.label);
  if (words.length === 0) return [];
  const needed = Math.min(2, words.length);
  return holdings.filter((h) => {
    const hay = haystack(h).toLowerCase();
    const hits = words.filter(
      (w) => hay.includes(w) || hay.includes(w.slice(0, -1)),
    );
    return hits.length >= needed;
  });
}

export function evaluatePolicyChecks(
  items: PolicyItem[],
  holdings: Holding[],
  fileCount: number,
): PolicyCheck[] {
  return items.slice(0, 12).map((item) => {
    const matched = matchPolicyItemToHoldings(item, holdings);
    if (matched.length > 0) {
      const first = matched[0];
      return {
        id: item.id,
        label: item.label,
        section: item.section,
        quote: item.quote,
        status: "found" as const,
        evidence: `Found in ${first.files.join(", ")} — ${first.count.toLocaleString("en-US")} ${first.label.toLowerCase()}`,
        files: first.files,
      };
    }
    return {
      id: item.id,
      label: item.label,
      section: item.section,
      quote: item.quote,
      status: "missing" as const,
      evidence: `Not in any of the ${fileCount} files`,
      files: [],
    };
  });
}
