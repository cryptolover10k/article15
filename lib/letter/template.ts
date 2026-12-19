// lib/letter/template.ts — the follow-up letter (spec §9).
//
// Pure functions over the Report JSON, so they are unit-tested in
// tests/letter.test.ts. The letter is built from the deterministic
// checks, never from LLM output: each missing/unclear Article 15 item
// becomes one numbered request citing its clause, and all missing
// policy items are grouped into a single Article 15(3) request.
//
// Dates the app doesn't know default to placeholders — never invented
// (spec §9). The user sends the letter themselves; Article 15 never
// contacts the company (spec §7).

import type { Report } from "@/lib/report";

export type LetterTone = "neutral" | "firm";

export interface LetterItem {
  id: string;
  /** Short label for the "Included in the letter" checkboxes. */
  label: string;
  /** The numbered request line, with its legal citation. */
  text: string;
}

export interface LetterOptions {
  tone: LetterTone;
  /** Item ids to include. Undefined or empty means all items — an
   *  empty selection must never produce a letter claiming the reply
   *  is complete (50-scenario feedback, finding E03). */
  include?: string[];
  name?: string;
  email?: string;
  requestDate?: string;
  replyDate?: string;
}

export interface Letter {
  /** Privacy contact from the policy, or "[COMPANY PRIVACY EMAIL]". */
  to: string;
  subject: string;
  body: string;
  items: LetterItem[];
}

export const PLACEHOLDERS = {
  requestDate: "[DATE OF YOUR REQUEST]",
  replyDate: "[DATE OF THEIR REPLY]",
  name: "[YOUR NAME]",
  email: "[YOUR ACCOUNT EMAIL]",
  to: "[COMPANY PRIVACY EMAIL]",
} as const;

/** mailto: links longer than this put only the subject in the link
 *  (spec §9): the user pastes the copied body instead. */
export const MAILTO_BODY_LIMIT = 1800;

/** The request line for each Article 15 check id (spec §5.1/§9).
 *  `source` needs the export: the seed names ads_targeting.dat. */
const ARTICLE_15_TEXTS: Record<string, string> = {
  copy: "A copy of my personal data (Article 15(3)).",
  purposes:
    "The purposes for which my personal data is processed (Article 15(1)(a)).",
  categories:
    "The categories of personal data you hold about me (Article 15(1)(b)).",
  recipients:
    "The recipients, or categories of recipients, my data has been shared with (Article 15(1)(c)).",
  retention:
    "How long my data will be stored, or the criteria used to decide this (Article 15(1)(d)).",
  automated:
    "Whether automated decision-making, including profiling, is used, and meaningful information about the logic involved (Article 15(1)(h)).",
  rights:
    "Information about my rights to rectify, erase and restrict the processing of my personal data, to object to processing, and to complain to a supervisory authority (Article 15(1)(e)–(f)).",
  transfers:
    "Information about transfers of my personal data to a third country or international organisation, and the safeguards in place (Article 15(2)).",
};

/** Noun phrases for policy data types, used in the grouped
 *  Article 15(3) request. Falls back to the check label, lowercased. */
const POLICY_NOUNS: Record<string, string> = {
  listening_history: "listening history",
  device_identifiers: "device identifiers",
  searches: "searches",
  precise_location: "precise location data",
  voice_search_recordings: "voice search recordings",
  playlists: "playlists",
  payment_history: "payment history",
  ad_interests: "ad-interest labels",
};

function joinList(items: string[]): string {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Compare policy section references ("§3.2", "§3.10") numerically by
 *  component, so §3.2 sorts before §3.10 — parsing "3.10" as the float
 *  3.1 inverted them (finding E07). Sections with no number sort last. */
function compareSections(a: string, b: string): number {
  const parts = (s: string): number[] | null => {
    const m = s.match(/\d+(?:\.\d+)*/);
    return m ? m[0].split(".").map(Number) : null;
  };
  const pa = parts(a);
  const pb = parts(b);
  if (pa === null && pb === null) return 0;
  if (pa === null) return 1;
  if (pb === null) return -1;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** All letter items for a report, in report order: missing/unclear
 *  Article 15 items first, then one grouped item for every policy
 *  data type the export doesn't contain. */
export function letterItems(report: Report): LetterItem[] {
  const items: LetterItem[] = [];
  const hasAdsTargeting = report.holdings.some((h) =>
    h.files.some((f) => f.endsWith("ads_targeting.dat")),
  );

  for (const check of report.article15) {
    if (check.status === "found") continue;
    let text: string;
    if (check.id === "source") {
      text = hasAdsTargeting
        ? "Where the ad-interest labels in ads_targeting.dat came from, if not from me (Article 15(1)(g))."
        : "Where you obtained personal data about me that I did not provide to you, including the source of any inferred data (Article 15(1)(g)).";
    } else {
      text =
        ARTICLE_15_TEXTS[check.id] ?? `${check.label} (${check.basis}).`;
    }
    items.push({ id: check.id, label: check.label, text });
  }

  const missingPolicy = report.policyChecks
    .filter((c) => c.status !== "found")
    .slice()
    .sort((a, b) => compareSections(a.section, b.section));
  if (missingPolicy.length > 0) {
    const nouns = missingPolicy.map(
      (c) => POLICY_NOUNS[c.id] ?? c.label.toLowerCase(),
    );
    const sections = missingPolicy.map((c) => c.section).join(", ");
    items.push({
      id: "policy_missing",
      label: `Policy items missing from the export: ${joinList(nouns)}`,
      text: `A copy of my ${joinList(nouns)}, which your privacy policy (${sections}) says you collect (Article 15(3)).`,
    });
  }
  return items;
}

/** The law phrase used in the letter. CCPA runs the GDPR item set
 *  (spec §5.4), so its letter uses the same Article 15 wording. */
function lawPhrase(report: Report): string {
  return report.law === "ukgdpr" ? "Article 15 UK GDPR" : "Article 15 GDPR";
}

/** Build the letter. Only the ids in `opts.include` are listed,
 *  renumbered from 1 (spec §9). An undefined or empty `include` means
 *  every item, per the LetterOptions contract. */
export function buildLetter(report: Report, opts: LetterOptions): Letter {
  const allItems = letterItems(report);
  const items =
    opts.include === undefined || opts.include.length === 0
      ? allItems
      : allItems.filter((item) => opts.include!.includes(item.id));

  const requestDate = opts.requestDate?.trim() || PLACEHOLDERS.requestDate;
  const replyDate = opts.replyDate?.trim() || PLACEHOLDERS.replyDate;
  const name = opts.name?.trim() || PLACEHOLDERS.name;
  const email = opts.email?.trim() || PLACEHOLDERS.email;
  const law = lawPhrase(report);
  const to = report.policy.contactEmail ?? PLACEHOLDERS.to;

  const lines: string[] = [];
  lines.push(`Dear ${report.company} privacy team,`, "");
  if (items.length === 0) {
    lines.push(
      `On ${requestDate} I asked for access to my personal data under ${law}. Thank you for your reply of ${replyDate}. Your reply appears to contain the information Article 15 requires.`,
    );
  } else {
    if (opts.tone === "firm") {
      lines.push(
        `On ${requestDate} I asked for access to my personal data under ${law}. Your reply of ${replyDate} is incomplete. Article 15 requires you to provide:`,
      );
    } else {
      lines.push(
        `On ${requestDate} I asked for access to my personal data under ${law}. Thank you for your reply of ${replyDate}. Some of the information Article 15 requires is missing. Please provide:`,
      );
    }
    lines.push("");
    items.forEach((item, i) => {
      lines.push(`${i + 1}. ${item.text}`);
    });
    lines.push("");
    if (opts.tone === "firm") {
      lines.push(
        "Please reply in full within one month of receiving this request (Article 12(3)). If I do not receive a complete reply, I may complain to the data protection authority.",
      );
    } else {
      lines.push(
        "Please reply within one month of receiving this request (Article 12(3)).",
      );
    }
  }
  lines.push("", "Kind regards,", name, `Account email: ${email}`);

  return {
    to,
    subject: `Follow-up to my access request under ${law}`,
    body: lines.join("\n"),
    items,
  };
}

/** "Reply due about {date}" — one month from the given date
 *  (spec §5.5), clamped to the end of shorter months. */
export function replyDueDate(from: Date = new Date()): string {
  const year = from.getFullYear();
  const month = from.getMonth();
  const day = from.getDate();
  const targetMonth = month + 1;
  const targetYear = year + Math.floor(targetMonth / 12);
  const targetMonthIndex = targetMonth % 12;
  const daysInTargetMonth = new Date(
    targetYear,
    targetMonthIndex + 1,
    0,
  ).getDate();
  const due = new Date(targetYear, targetMonthIndex, Math.min(day, daysInTargetMonth));
  return due.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** mailto: href for the letter. When the body is too long for an
 *  email link (~1,800 chars, spec §9), only the subject goes in the
 *  link and the caller tells the user to paste the copied body. */
export function mailtoHref(letter: {
  to: string;
  subject: string;
  body: string;
}): { href: string; bodyTooLong: boolean } {
  const toPart =
    letter.to && !letter.to.startsWith("[") ? letter.to : "";
  const subject = `subject=${encodeURIComponent(letter.subject)}`;
  if (letter.body.length > MAILTO_BODY_LIMIT) {
    return { href: `mailto:${toPart}?${subject}`, bodyTooLong: true };
  }
  return {
    href: `mailto:${toPart}?${subject}&body=${encodeURIComponent(letter.body)}`,
    bodyTooLong: false,
  };
}
