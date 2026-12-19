// lib/policy/extract.ts — extract the data types a privacy policy says
// it collects (spec §4.1 step 3).
//
// Pure functions over the policy HTML, so they are unit-testable against
// the seed policy (seed/tunewave_privacy.html). Each item carries a
// section number and a short quote (≤ 25 words each, spec §4.1).
//
// How it works: find the "What data we collect" section (an h2), then
// take its numbered h3 subsections (§3.1, §3.2, …) — each heading is a
// data type and its first paragraph is the quote. If the policy has no
// numbered subsections, fall back to the list items under that section.
// Heading variants ("Data we collect", "Information we collect",
// "What we collect") are accepted too — requiring the exact seed
// phrasing made the whole comparison silently disappear on a common
// heading (50-scenario feedback, finding C03).

export interface PolicyItem {
  id: string;
  label: string;
  section: string;
  quote: string;
}

export interface ExtractedPolicy {
  items: PolicyItem[];
  contactEmail?: string;
  /** Number of top-level (h2) sections in the policy. */
  sections: number;
  /** ISO date, e.g. "2026-10-03", when the policy states a version date. */
  versionDate?: string;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function firstSentence(text: string): string {
  const m = text.match(/^[^.!?]+[.!?]/);
  return (m ? m[0] : text).trim();
}

function truncateWords(text: string, maxWords = 25): string {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > maxWords
    ? `${words.slice(0, maxWords).join(" ")}…`
    : text;
}

function slugify(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

interface Section {
  level: number;
  heading: string;
  body: string;
  listItems: string[];
}

/** Walk h2/h3 headings and the paragraphs/list items under them. */
function parseSections(html: string): Section[] {
  const re = /<(h[23]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const sections: Section[] = [];
  let current: Section | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const text = stripTags(m[2]);
    if (!text) continue;
    if (tag === "h2" || tag === "h3") {
      current = { level: Number(tag[1]), heading: text, body: "", listItems: [] };
      sections.push(current);
    } else if (current && tag === "p") {
      current.body = current.body ? `${current.body} ${text}` : text;
    } else if (current && tag === "li") {
      current.listItems.push(text);
    }
  }
  return sections;
}

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

export function extractPolicy(html: string): ExtractedPolicy {
  const text = stripTags(html);
  const sections = parseSections(html);
  const h2Count = sections.filter((s) => s.level === 2).length;

  let versionDate: string | undefined;
  const versionMatch = text.match(/version dated (\d{1,2}) (\w+) (\d{4})/i);
  if (versionMatch) {
    const month = MONTHS[versionMatch[2].toLowerCase()];
    if (month) {
      versionDate = `${versionMatch[3]}-${month}-${versionMatch[1].padStart(2, "0")}`;
    }
  }

  const emailMatch =
    text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  const contactEmail =
    emailMatch.find((e) => e.toLowerCase().includes("privacy")) ??
    emailMatch[0];

  const collectIdx = sections.findIndex(
    (s) =>
      s.level === 2 &&
      /(what|the) (data|information) (we |you )?collect|(data|information) (we|you) collect|what we collect|personal data we collect/i.test(
        s.heading,
      ),
  );
  const items: PolicyItem[] = [];
  if (collectIdx >= 0) {
    const collectSection = sections[collectIdx];
    const collectNumber =
      collectSection.heading.match(/^(\d+(?:\.\d+)*)/)?.[1] ?? "";
    for (
      let i = collectIdx + 1;
      i < sections.length && sections[i].level === 3;
      i++
    ) {
      const s = sections[i];
      const numMatch = s.heading.match(/^(\d+(?:\.\d+)+)\s+(.*)$/);
      const section = numMatch ? `§${numMatch[1]}` : "";
      const label = numMatch ? numMatch[2].trim() : s.heading;
      const quote = truncateWords(firstSentence(s.body), 25);
      if (!label || !quote) continue;
      items.push({ id: slugify(label), label, section, quote });
    }
    // Fallback: no numbered subsections — use the list items under the
    // "collect" heading instead.
    if (items.length === 0) {
      for (const li of collectSection.listItems.slice(0, 12)) {
        const label = truncateWords(li, 6).replace(/[.!?]$/, "");
        items.push({
          id: slugify(label),
          label,
          section: collectNumber ? `§${collectNumber}` : "",
          quote: truncateWords(li, 25),
        });
      }
    }
  }

  return {
    items: items.slice(0, 12),
    contactEmail,
    sections: h2Count,
    versionDate,
  };
}
