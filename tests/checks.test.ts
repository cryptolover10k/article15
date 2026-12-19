// tests/checks.test.ts — unit tests for lib/checks/*, lib/policy/* and
// lib/redact.ts (spec §5, §16.3).
//
// Run with: npm test  (node --test, built-in runner, no dependencies)
// The seed must produce exactly 9 found / 6 missing / 1 unclear = 16
// (spec §5.3/§8.1). The fixtures below are the seed's own data: the
// cover letter text from scripts/make-seed.ts, the committed policy
// file seed/tunewave_privacy.html, and the §8 holdings.

// The test file imports lib code with explicit .ts extensions and is
// excluded from tsconfig so `next build` type-checking stays green.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  evaluateArticle15,
  type Article15Inputs,
} from "../lib/checks/article15.ts";
import { extractReplySignals } from "../lib/checks/reply-signals.ts";
import { evaluatePolicyChecks } from "../lib/checks/policy.ts";
import { headline, scoreChecks, subline } from "../lib/checks/score.ts";
import { extractPolicy } from "../lib/policy/extract.ts";
import { isPublicIp } from "../lib/policy/fetch.ts";
import { redactExample } from "../lib/redact.ts";
import type { Holding } from "../lib/report.ts";

/* ---------- seed fixtures ---------- */

// The seed's cover letter (scripts/make-seed.ts README_TXT, verbatim).
const SEED_README = `Tunewave — Your data export
============================

Dear listener,

Thank you for your access request of 12 November 2026. Here is a copy
of the personal data Tunewave holds about you, as of 10 December 2026.

What is in this export
-----------------------
Your listening history (StreamingHistory_0.json and monthly history
files), your searches (SearchQueries.json), your playlists
(Playlists.json), your payment history (Payments.csv), your ad interests
(ads_targeting.dat) and your taste profile (Inferences.json), which
summarises 61 traits we inferred about your listening.

Why we use your data
---------------------
We use your data to provide the Tunewave service, to personalise what
you hear, and to show advertising that may interest you.

Who we share it with
---------------------
We may share your data with our trusted partners.

Your rights
-----------
You have the right to access, rectify, erase and restrict the
processing of your personal data, to object to processing, and to
complain to your supervisory authority.

If you have questions about this export, contact our privacy team at
privacy@tunewave.example.

Tunewave Privacy Team
Account: demo.listener@tunewave.example
`;

// The §8 holdings for the seed export.
const SEED_HOLDINGS: Holding[] = [
  {
    label: "plays in your listening history",
    count: 14_220,
    files: ["tunewave_export/StreamingHistory_0.json"],
  },
  {
    label: "searches",
    count: 1_032,
    files: ["tunewave_export/SearchQueries.json"],
  },
  {
    label: "ad-interest labels about you",
    count: 214,
    files: ["tunewave_export/ads_targeting.dat"],
    parsedBy: "read_ads_targeting.py",
  },
  {
    label: "traits in your taste profile",
    count: 61,
    files: ["tunewave_export/Inferences.json"],
  },
  { label: "playlists", count: 38, files: ["tunewave_export/Playlists.json"] },
  {
    label: "payment receipts",
    count: 24,
    files: ["tunewave_export/Payments.csv"],
  },
];

function seedArticle15Inputs(): Article15Inputs {
  const signals = extractReplySignals(SEED_README);
  return {
    machineReadableFiles: 85,
    fileCount: 87,
    categoryCount: 6,
    purposesStated: signals.purposesStated,
    categoriesListed: signals.categoriesListed,
    recipientsNamed: signals.recipientsNamed,
    recipientsCategoriesSpecific: signals.recipientsCategoriesSpecific,
    recipientsVagueOnly: signals.recipientsVagueOnly,
    recipientsVaguePhrase: signals.recipientsVaguePhrase,
    retentionStated: signals.retentionStated,
    sourceStated: signals.sourceStated,
    inferredOrThirdPartyPresent: true,
    automatedStated: signals.automatedStated,
    automatedLogicExplained: signals.automatedLogicExplained,
    inferencesPresent: true,
    inferenceCount: 61,
    rightsRectify: signals.rightsRectify,
    rightsErase: signals.rightsErase,
    rightsRestrict: signals.rightsRestrict,
    rightsObject: signals.rightsObject,
    rightsComplain: signals.rightsComplain,
    transfersMentioned: signals.transfersMentioned,
    transfersSafeguardsStated: signals.transfersSafeguardsStated,
  };
}

/* ---------- reply signals: the seed cover letter ---------- */

test("extractReplySignals reads the seed cover letter", () => {
  const s = extractReplySignals(SEED_README);
  assert.equal(s.purposesStated, true);
  assert.equal(s.categoriesListed, true);
  assert.equal(s.recipientsNamed, false);
  assert.equal(s.recipientsCategoriesSpecific, false);
  assert.equal(s.recipientsVagueOnly, true);
  assert.equal(s.recipientsVaguePhrase, "trusted partners");
  assert.equal(s.retentionStated, false);
  assert.equal(s.sourceStated, false);
  assert.equal(s.automatedStated, false);
  assert.equal(s.automatedLogicExplained, false);
  assert.equal(s.rightsRectify, true);
  assert.equal(s.rightsErase, true);
  assert.equal(s.rightsRestrict, true);
  assert.equal(s.rightsObject, true);
  assert.equal(s.rightsComplain, true);
  assert.equal(s.transfersMentioned, false);
});

test("extractReplySignals finds a named recipient and a retention period", () => {
  const s = extractReplySignals(
    "We share your data with Acme Analytics Ltd (privacy@acme.example). " +
      "We keep your data for 12 months after you close your account.",
  );
  assert.equal(s.recipientsNamed, true);
  assert.equal(s.recipientsVagueOnly, false);
  assert.equal(s.retentionStated, true);
});

test("extractReplySignals finds a stated source and a stated no-profiling position", () => {
  const s = extractReplySignals(
    "The ad interests came from data we obtained from our advertising partners. " +
      "We do not use automated decision-making or profiling.",
  );
  assert.equal(s.sourceStated, true);
  assert.equal(s.automatedStated, true);
});

/* ---------- Article 15 rules (spec §5.1) ---------- */

test("evaluateArticle15 on the seed: 4 found / 3 missing / 1 unclear", () => {
  const rows = evaluateArticle15(seedArticle15Inputs());
  assert.equal(rows.length, 8);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r.status]));
  assert.deepEqual(byId, {
    copy: "found",
    purposes: "found",
    categories: "found",
    recipients: "missing",
    retention: "missing",
    source: "unclear",
    automated: "missing",
    rights: "found",
  });
  const recipients = rows.find((r) => r.id === "recipients");
  assert.match(
    recipients?.evidence ?? "",
    /Mentions “trusted partners” but names no recipients/,
  );
  const source = rows.find((r) => r.id === "source");
  assert.equal(source?.status, "unclear");
});

test("evaluateArticle15: no inferred data and no source stated is found", () => {
  const inputs = seedArticle15Inputs();
  inputs.inferredOrThirdPartyPresent = false;
  inputs.inferencesPresent = false;
  inputs.inferenceCount = 0;
  const rows = evaluateArticle15(inputs);
  assert.equal(rows.find((r) => r.id === "source")?.status, "found");
  // And without inferences, an unstated automated-decision position is unclear.
  assert.equal(rows.find((r) => r.id === "automated")?.status, "unclear");
});

test("evaluateArticle15: stated source and explained profiling are found", () => {
  const inputs = seedArticle15Inputs();
  inputs.sourceStated = true;
  inputs.automatedStated = true;
  inputs.automatedLogicExplained = true;
  const rows = evaluateArticle15(inputs);
  assert.equal(rows.find((r) => r.id === "source")?.status, "found");
  assert.equal(rows.find((r) => r.id === "automated")?.status, "found");
});

test("evaluateArticle15: rights missing the complaint right are missing", () => {
  const inputs = seedArticle15Inputs();
  inputs.rightsComplain = false;
  const rows = evaluateArticle15(inputs);
  const rights = rows.find((r) => r.id === "rights");
  assert.equal(rights?.status, "missing");
  assert.match(rights?.evidence ?? "", /complaint to a supervisory authority/);
});

test("evaluateArticle15: transfers row only appears when transfers are mentioned", () => {
  const plain = evaluateArticle15(seedArticle15Inputs());
  assert.equal(plain.some((r) => r.id === "transfers"), false);
  const inputs = seedArticle15Inputs();
  inputs.transfersMentioned = true;
  const withTransfers = evaluateArticle15(inputs);
  assert.equal(
    withTransfers.find((r) => r.id === "transfers")?.status,
    "missing",
  );
  inputs.transfersSafeguardsStated = true;
  const withSafeguards = evaluateArticle15(inputs);
  assert.equal(
    withSafeguards.find((r) => r.id === "transfers")?.status,
    "found",
  );
});

/* ---------- policy extraction (spec §4.1 step 3, §8.1) ---------- */

function seedPolicyHtml(): string {
  return readFileSync(
    join(import.meta.dirname, "..", "seed", "tunewave_privacy.html"),
    "utf8",
  );
}

test("extractPolicy on the seed policy: 8 items, 14 sections, 2026-10-03", () => {
  const extracted = extractPolicy(seedPolicyHtml());
  assert.equal(extracted.sections, 14);
  assert.equal(extracted.versionDate, "2026-10-03");
  assert.equal(extracted.contactEmail, "privacy@tunewave.example");
  assert.equal(extracted.items.length, 8);
  assert.deepEqual(
    extracted.items.map((i) => i.id),
    [
      "listening_history",
      "device_identifiers",
      "searches",
      "precise_location",
      "voice_search_recordings",
      "playlists",
      "payment_history",
      "ad_interests",
    ],
  );
  assert.deepEqual(
    extracted.items.map((i) => i.section),
    ["§3.1", "§3.2", "§3.3", "§3.4", "§3.5", "§3.6", "§3.7", "§3.8"],
  );
  for (const item of extracted.items) {
    assert.ok(
      item.quote.split(/\s+/).length <= 25,
      `${item.id}: quote over 25 words`,
    );
    assert.ok(item.quote.length > 0, `${item.id}: empty quote`);
  }
  assert.equal(
    extracted.items[0].quote,
    "We collect your listening history, including the songs you play and when you play them.",
  );
});

/* ---------- policy checks (spec §5.2) ---------- */

test("evaluatePolicyChecks on the seed: 5 found / 3 missing", () => {
  const extracted = extractPolicy(seedPolicyHtml());
  const checks = evaluatePolicyChecks(extracted.items, SEED_HOLDINGS, 87);
  assert.equal(checks.length, 8);
  const byId = Object.fromEntries(checks.map((c) => [c.id, c.status]));
  assert.deepEqual(byId, {
    listening_history: "found",
    device_identifiers: "missing",
    searches: "found",
    precise_location: "missing",
    voice_search_recordings: "missing",
    playlists: "found",
    payment_history: "found",
    ad_interests: "found",
  });
  const missing = checks.find((c) => c.id === "precise_location");
  assert.equal(missing?.evidence, "Not in any of the 87 files");
  assert.equal(missing?.section, "§3.4");
  assert.equal(
    missing?.quote,
    "We collect your precise location when you allow it.",
  );
  const found = checks.find((c) => c.id === "ad_interests");
  assert.match(found?.evidence ?? "", /214 ad-interest labels about you/);
});

/* ---------- the seed score: exactly 9 / 6 / 1 (spec §5.3/§8.1) ---------- */

test("the seed scores exactly 9 found / 6 missing / 1 unclear = 16", () => {
  const article15 = evaluateArticle15(seedArticle15Inputs());
  const extracted = extractPolicy(seedPolicyHtml());
  const policyChecks = evaluatePolicyChecks(
    extracted.items,
    SEED_HOLDINGS,
    87,
  );
  const score = scoreChecks(article15, policyChecks);
  assert.deepEqual(score, {
    found: 9,
    missing: 6,
    unclear: 1,
    total: 16,
  });
  assert.equal(headline("Tunewave", score), "Tunewave’s reply looks incomplete");
  assert.equal(
    subline(score),
    "9 of 16 checks passed. 6 things look missing and 1 is unclear.",
  );
});

test("headline is complete when nothing is missing or unclear", () => {
  const score = { found: 16, missing: 0, unclear: 0, total: 16 };
  assert.equal(headline("Tunewave", score), "Tunewave’s reply looks complete");
  assert.equal(
    subline(score),
    "16 of 16 checks passed. 0 things look missing and 0 are unclear.",
  );
});

/* ---------- policy fetch safety (spec §3.3) ---------- */

test("isPublicIp blocks private, loopback and reserved ranges", () => {
  for (const ip of [
    "10.0.0.1",
    "127.0.0.1",
    "169.254.1.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "192.0.2.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "::1",
    "fe80::1",
    "fc00::1",
    "2001:db8::1",
  ]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of [
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1",
    "192.0.3.1",
    "2606:4700:4700::1111",
  ]) {
    assert.equal(isPublicIp(ip), true, ip);
  }
});

/* ---------- redaction (spec §7) ---------- */

test("redactExample redacts emails and plain strings", () => {
  assert.equal(redactExample("jane@gmail.com"), "j•••@gmail.com");
  assert.equal(
    redactExample("The Midnight Cartographers"),
    "Th•••rs",
  );
  assert.equal(redactExample("ab"), "a•••");
  assert.equal(redactExample(""), "");
});

/* ---------- 50-scenario findings, fixed 2026-12-19 ---------- */
/* docs/FEEDBACK-50-SCENARIOS.md: plain-English replies must not score
 * missing (B02/B03/B07/B08/B09), vague retention and a contact email
 * must not score found (B04/B06), heading variants must extract
 * (C03), identifier holdings must match (C05), and the IP guard must
 * classify parsed addresses (F03/F04). */

test("extractReplySignals reads plain-English purposes, categories, profiling, source and rights", () => {
  const s = extractReplySignals(
    "We process your personal data to operate your account and prevent fraud. " +
      "This export contains your profile, your messages and your photos. " +
      "We use profiling to recommend songs you may like. " +
      "Some of the data in this export came from our advertising partners. " +
      "You can ask us to correct or delete your data, restrict its use, " +
      "object at any time, and complain to the ICO.",
  );
  assert.equal(s.purposesStated, true);
  assert.equal(s.categoriesListed, true);
  assert.equal(s.automatedStated, true);
  assert.equal(s.sourceStated, true);
  assert.equal(s.rightsRectify, true);
  assert.equal(s.rightsErase, true);
  assert.equal(s.rightsRestrict, true);
  assert.equal(s.rightsObject, true);
  assert.equal(s.rightsComplain, true);
});

test("extractReplySignals: 'as long as necessary' is not a retention period or criteria", () => {
  assert.equal(
    extractReplySignals("We keep your data as long as necessary.")
      .retentionStated,
    false,
  );
  // A criterion tied to the account does count.
  assert.equal(
    extractReplySignals("We keep your data as long as your account exists.")
      .retentionStated,
    true,
  );
  assert.equal(
    extractReplySignals("We delete account data 90 days after closure.")
      .retentionStated,
    true,
  );
});

test("extractReplySignals: sharing with no one names no recipient, and answers 15(1)(c)", () => {
  const s = extractReplySignals(
    "We do not share your data with anyone; questions go to privacy@acme.example.",
  );
  assert.equal(s.recipientsNamed, false);
  assert.equal(s.recipientsNoneStated, true);

  const inputs = {
    ...seedArticle15Inputs(),
    recipientsNamed: false,
    recipientsCategoriesSpecific: false,
    recipientsVagueOnly: false,
    recipientsNoneStated: true,
  };
  const rows = evaluateArticle15(inputs);
  const recipients = rows.find((r) => r.id === "recipients");
  assert.equal(recipients?.status, "found");
  assert.match(recipients?.evidence ?? "", /not shared with anyone/);

  // Vague sharing mentioned alongside wins over the none claim.
  const vagueRows = evaluateArticle15({
    ...inputs,
    recipientsVagueOnly: true,
    recipientsVaguePhrase: "trusted partners",
  });
  assert.equal(
    vagueRows.find((r) => r.id === "recipients")?.status,
    "missing",
  );
});

test("extractPolicy accepts the 'Data we collect' heading variant", () => {
  const p = extractPolicy(`<html><body>
<h2>2. Data we collect</h2>
<h3>2.1 Account data</h3><p>We collect your name and email address.</p>
<h3>2.2 Usage data</h3><p>We collect records of how you use the app.</p>
</body></html>`);
  assert.equal(p.items.length, 2);
  assert.equal(p.items[0].id, "account_data");
});

test("evaluatePolicyChecks: device identifiers evidenced by an identifiers holding", () => {
  const rows = evaluatePolicyChecks(
    [
      {
        id: "device_identifiers",
        label: "Device identifiers",
        section: "§3.2",
        quote: "We collect identifiers for the devices you use.",
      },
    ],
    [{ label: "advertising identifiers", count: 3, files: ["identifiers.json"] }],
    40,
  );
  assert.equal(rows[0].status, "found");
});

test("isPublicIp blocks 0.0.0.0/8, CGNAT, and every IPv6 loopback spelling", () => {
  for (const ip of [
    "0.0.0.0",
    "0.1.2.3",
    "100.64.0.1",
    "100.127.255.255",
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "0000:0000:0000:0000:0000:0000:0000:0001",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "fe80::1",
    "febf::1",
    "fd00::1",
    "ff02::1",
    "2001:db8::1",
    "64:ff9b::a9fe:a9fe", // NAT64 embedding 169.254.169.254
  ]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["100.128.0.1", "8.8.8.8", "2606:4700:4700::1111"]) {
    assert.equal(isPublicIp(ip), true, ip);
  }
});
