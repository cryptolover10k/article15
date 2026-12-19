// tests/letter.test.ts — unit tests for lib/letter/template.ts (spec §9,
// §16.3). Tests first: the template is the follow-up letter the user
// sends themselves, so every sentence, citation and placeholder matters.
//
// Run with: npm test  (node --test, built-in runner, no dependencies)
// The seed report below is the 9/6/1 Tunewave report from spec §8.1:
// Article 15 missing = recipients, retention, automated; unclear =
// source; policy missing = device identifiers (§3.2), precise location
// (§3.4), voice search recordings (§3.5).

// The test file imports lib code with explicit .ts extensions and is
// excluded from tsconfig so `next build` type-checking stays green.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildLetter,
  letterItems,
  mailtoHref,
  replyDueDate,
  type LetterOptions,
} from "../lib/letter/template.ts";
import type { Report } from "../lib/report.ts";

function seedReport(): Report {
  return {
    company: "Tunewave",
    law: "gdpr",
    createdAt: "2026-12-10T21:00:00Z",
    export: {
      fileName: "tunewave_export.zip",
      sizeBytes: 327155712,
      fileCount: 87,
      folders: 4,
    },
    policy: {
      url: "https://tunewave.example/privacy",
      versionDate: "2026-10-03",
      sections: 14,
      fetched: true,
      contactEmail: "privacy@tunewave.example",
    },
    score: { found: 9, missing: 6, unclear: 1, total: 16 },
    article15: [
      { id: "copy", label: "A copy of your data", basis: "Art. 15(3)", status: "found", evidence: "87 files in 9 categories", files: [] },
      { id: "purposes", label: "Why they use it", basis: "Art. 15(1)(a)", status: "found", evidence: "Purposes stated in the cover letter", files: ["README.txt"] },
      { id: "categories", label: "What kinds of data they hold", basis: "Art. 15(1)(b)", status: "found", evidence: "Categories listed in the cover letter", files: ["README.txt"] },
      { id: "recipients", label: "Who they share it with", basis: "Art. 15(1)(c)", status: "missing", evidence: "Mentions “trusted partners” but names no recipients or types of recipient", files: ["README.txt"] },
      { id: "retention", label: "How long they keep it", basis: "Art. 15(1)(d)", status: "missing", evidence: "No retention period or criteria stated", files: ["README.txt"] },
      { id: "source", label: "Where they got data you didn’t give", basis: "Art. 15(1)(g)", status: "unclear", evidence: "Ad-interest labels exist with no source stated", files: ["ads_targeting.dat"] },
      { id: "automated", label: "Automated decisions or profiling", basis: "Art. 15(1)(h)", status: "missing", evidence: "A taste profile with 61 traits exists with no explanation of the logic", files: ["Inferences.json"] },
      { id: "rights", label: "Your rights, including to complain", basis: "Art. 15(1)(e)–(f)", status: "found", evidence: "Rights and the complaint right are stated", files: ["README.txt"] },
    ],
    policyChecks: [
      { id: "listening_history", label: "Listening history", section: "§3.1", quote: "We collect your listening history, including the songs you play and when you play them.", status: "found", evidence: "14,220 plays in your listening history", files: ["StreamingHistory_0.json"] },
      { id: "device_identifiers", label: "Device identifiers", section: "§3.2", quote: "We collect identifiers for the devices you use.", status: "missing", evidence: "Not in any of the 87 files", files: [] },
      { id: "searches", label: "Searches", section: "§3.3", quote: "We collect the searches you make in Tunewave.", status: "found", evidence: "1,032 searches", files: ["SearchQueries.json"] },
      { id: "precise_location", label: "Precise location", section: "§3.4", quote: "We collect your precise location when you allow it.", status: "missing", evidence: "Not in any of the 87 files", files: [] },
      { id: "voice_search_recordings", label: "Voice search recordings", section: "§3.5", quote: "We keep recordings of your voice searches.", status: "missing", evidence: "Not in any of the 87 files", files: [] },
      { id: "playlists", label: "Playlists", section: "§3.6", quote: "We collect the playlists you create and follow.", status: "found", evidence: "38 playlists", files: ["Playlists.json"] },
      { id: "payment_history", label: "Payment history", section: "§3.7", quote: "We collect your payment history.", status: "found", evidence: "24 payment receipts", files: ["Payments.csv"] },
      { id: "ad_interests", label: "Ad interests", section: "§3.8", quote: "We collect ad-interest labels about you.", status: "found", evidence: "214 ad-interest labels about you", files: ["ads_targeting.dat"] },
    ],
    holdings: [
      { label: "plays in your listening history", count: 14220, files: ["StreamingHistory_0.json"] },
      { label: "searches", count: 1032, files: ["SearchQueries.json"] },
      { label: "ad-interest labels about you", count: 214, files: ["ads_targeting.dat"], parsedBy: "read_ads_targeting.py" },
      { label: "traits in your taste profile", count: 61, files: ["Inferences.json"] },
      { label: "playlists", count: 38, files: ["Playlists.json"] },
      { label: "payment receipts", count: 24, files: ["Payments.csv"] },
    ],
  };
}

const DEFAULT_OPTS: LetterOptions = {
  tone: "neutral",
  include: undefined,
};

/* ---------- letter items: the seed has exactly 5 (spec §9) ---------- */

test("letterItems on the seed: 5 items, policy items grouped into one", () => {
  const items = letterItems(seedReport());
  assert.deepEqual(
    items.map((i) => i.id),
    ["recipients", "retention", "source", "automated", "policy_missing"],
  );
  assert.equal(
    items[0].text,
    "The recipients, or categories of recipients, my data has been shared with (Article 15(1)(c)).",
  );
  assert.equal(
    items[1].text,
    "How long my data will be stored, or the criteria used to decide this (Article 15(1)(d)).",
  );
  assert.equal(
    items[2].text,
    "Where the ad-interest labels in ads_targeting.dat came from, if not from me (Article 15(1)(g)).",
  );
  assert.equal(
    items[3].text,
    "Whether automated decision-making, including profiling, is used, and meaningful information about the logic involved (Article 15(1)(h)).",
  );
  assert.equal(
    items[4].text,
    "A copy of my device identifiers, precise location data and voice search recordings, which your privacy policy (§3.2, §3.4, §3.5) says you collect (Article 15(3)).",
  );
});

test("letterItems: no missing or unclear items means no letter items", () => {
  const report = seedReport();
  for (const c of report.article15) c.status = "found";
  for (const c of report.policyChecks) c.status = "found";
  assert.deepEqual(letterItems(report), []);
});

test("letterItems: a single missing policy item is still one grouped item", () => {
  const report = seedReport();
  for (const c of report.article15) c.status = "found";
  for (const c of report.policyChecks) {
    c.status = c.id === "precise_location" ? "missing" : "found";
  }
  const items = letterItems(report);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "policy_missing");
  assert.equal(
    items[0].text,
    "A copy of my precise location data, which your privacy policy (§3.4) says you collect (Article 15(3)).",
  );
});

test("letterItems: source without an ad-interest holding uses generic wording", () => {
  const report = seedReport();
  report.holdings = report.holdings.filter(
    (h) => !h.files.some((f) => f.endsWith("ads_targeting.dat")),
  );
  const source = letterItems(report).find((i) => i.id === "source");
  assert.equal(
    source?.text,
    "Where you obtained personal data about me that I did not provide to you, including the source of any inferred data (Article 15(1)(g)).",
  );
});

/* ---------- neutral template (spec §9, verbatim structure) ---------- */

test("buildLetter neutral: subject, To, intro, numbered items, deadline, placeholders", () => {
  const letter = buildLetter(seedReport(), DEFAULT_OPTS);
  assert.equal(letter.to, "privacy@tunewave.example");
  assert.equal(
    letter.subject,
    "Follow-up to my access request under Article 15 GDPR",
  );
  assert.equal(letter.items.length, 5);
  const body = letter.body;
  assert.match(body, /^Dear Tunewave privacy team,/);
  assert.match(
    body,
    /On \[DATE OF YOUR REQUEST\] I asked for access to my personal data under Article 15 GDPR\. Thank you for your reply of \[DATE OF THEIR REPLY\]\. Some of the information Article 15 requires is missing\. Please provide:/,
  );
  assert.match(body, /1\. The recipients, or categories of recipients/);
  assert.match(body, /2\. How long my data will be stored/);
  assert.match(body, /3\. Where the ad-interest labels in ads_targeting\.dat came from/);
  assert.match(body, /4\. Whether automated decision-making/);
  assert.match(body, /5\. A copy of my device identifiers, precise location data and voice search recordings/);
  assert.match(
    body,
    /Please reply within one month of receiving this request \(Article 12\(3\)\)\./,
  );
  assert.match(body, /Kind regards,\n\[YOUR NAME\]\nAccount email: \[YOUR ACCOUNT EMAIL\]/);
  // No dates are ever invented.
  assert.doesNotMatch(body, /2026|2027/);
});

test("buildLetter fills in the details the user provides", () => {
  const letter = buildLetter(seedReport(), {
    tone: "neutral",
    name: "Ada Lovelace",
    email: "ada@example.com",
    requestDate: "12 November 2026",
    replyDate: "10 December 2026",
  });
  assert.match(letter.body, /On 12 November 2026 I asked/);
  assert.match(letter.body, /Thank you for your reply of 10 December 2026\./);
  assert.match(letter.body, /Kind regards,\nAda Lovelace\nAccount email: ada@example.com/);
});

test("buildLetter without a policy contact uses the placeholder To", () => {
  const report = seedReport();
  report.policy.contactEmail = undefined;
  const letter = buildLetter(report, DEFAULT_OPTS);
  assert.equal(letter.to, "[COMPANY PRIVACY EMAIL]");
});

/* ---------- firm tone (spec §9) ---------- */

test("buildLetter firm: intro and closing are replaced, items unchanged", () => {
  const letter = buildLetter(seedReport(), { tone: "firm" });
  assert.match(
    letter.body,
    /On \[DATE OF YOUR REQUEST\] I asked for access to my personal data under Article 15 GDPR\. Your reply of \[DATE OF THEIR REPLY\] is incomplete\. Article 15 requires you to provide:/,
  );
  assert.doesNotMatch(letter.body, /Thank you for your reply/);
  assert.match(
    letter.body,
    /Please reply in full within one month of receiving this request \(Article 12\(3\)\)\. If I do not receive a complete reply, I may complain to the data protection authority\./,
  );
  assert.match(letter.body, /1\. The recipients, or categories of recipients/);
  assert.match(letter.body, /5\. A copy of my device identifiers/);
});

/* ---------- include: only checked items, renumbered (spec §9) ---------- */

test("buildLetter include: only checked items are listed, renumbered from 1", () => {
  const letter = buildLetter(seedReport(), {
    tone: "neutral",
    include: ["retention", "policy_missing"],
  });
  assert.equal(letter.items.length, 2);
  assert.match(letter.body, /1\. How long my data will be stored/);
  assert.match(letter.body, /2\. A copy of my device identifiers/);
  assert.doesNotMatch(letter.body, /recipients/);
  assert.doesNotMatch(letter.body, /^3\. /m);
});

test("buildLetter include: unknown ids are ignored, order follows the report", () => {
  const letter = buildLetter(seedReport(), {
    tone: "neutral",
    include: ["policy_missing", "not_a_real_id", "recipients"],
  });
  assert.deepEqual(
    letter.items.map((i) => i.id),
    ["recipients", "policy_missing"],
  );
  assert.match(letter.body, /1\. The recipients/);
  assert.match(letter.body, /2\. A copy of my device identifiers/);
});

test("buildLetter with nothing missing says the reply looks complete", () => {
  const report = seedReport();
  for (const c of report.article15) c.status = "found";
  for (const c of report.policyChecks) c.status = "found";
  const letter = buildLetter(report, DEFAULT_OPTS);
  assert.equal(letter.items.length, 0);
  assert.match(
    letter.body,
    /Your reply appears to contain the information Article 15 requires\./,
  );
  assert.doesNotMatch(letter.body, /Please provide:/);
});

/* ---------- reply due date (spec §5.5) ---------- */

test("replyDueDate is one month on, with month-end clamping", () => {
  assert.equal(
    replyDueDate(new Date(2026, 11, 11)),
    "11 January 2027",
  );
  assert.equal(
    replyDueDate(new Date(2027, 0, 31)),
    "28 February 2027",
  );
  assert.equal(
    replyDueDate(new Date(2026, 11, 31)),
    "31 January 2027",
  );
});

/* ---------- mailto (spec §9) ---------- */

test("mailtoHref includes the body when short, subject only when over ~1,800 chars", () => {
  const short = mailtoHref({
    to: "privacy@tunewave.example",
    subject: "Follow-up",
    body: "Hello.",
  });
  assert.equal(
    short.href,
    "mailto:privacy@tunewave.example?subject=Follow-up&body=Hello.",
  );
  assert.equal(short.bodyTooLong, false);

  const long = mailtoHref({
    to: "privacy@tunewave.example",
    subject: "Follow-up",
    body: "x".repeat(2000),
  });
  assert.equal(
    long.href,
    "mailto:privacy@tunewave.example?subject=Follow-up",
  );
  assert.equal(long.bodyTooLong, true);
});

/* ---------- 50-scenario findings, fixed 2026-12-19 ---------- */

test("buildLetter with include: [] means all items, never a completeness claim", () => {
  const letter = buildLetter(seedReport(), { tone: "neutral", include: [] });
  assert.equal(letter.items.length, 5);
  assert.ok(!letter.body.includes("appears to contain the information"));
});

test("grouped policy sections sort §3.2 before §3.10", () => {
  const report = seedReport();
  report.policyChecks = [
    { id: "precise_location", label: "Precise location", section: "§3.10", quote: "q", status: "missing", evidence: "Not in any of the 87 files", files: [] },
    { id: "device_identifiers", label: "Device identifiers", section: "§3.2", quote: "q", status: "missing", evidence: "Not in any of the 87 files", files: [] },
  ];
  const grouped = letterItems(report).find((i) => i.id === "policy_missing");
  assert.ok(grouped);
  assert.ok(grouped.text.includes("(§3.2, §3.10)"), grouped.text);
});
