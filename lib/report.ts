// lib/report.ts — the Report JSON shape (spec §8) and shared check types.
//
// The report is the only thing the server keeps after a check (in
// memory, 30 minutes, then dropped — spec §7). Nothing in it contains
// raw export contents: holdings carry counts and at most 3 short
// examples, which the UI redacts by default (lib/redact.ts).

import type { Law } from "./jobs";

export type CheckStatus = "found" | "missing" | "unclear";

export interface Article15Check {
  id: string;
  label: string;
  basis: string;
  status: CheckStatus;
  evidence: string;
  files: string[];
}

export interface PolicyCheck {
  id: string;
  label: string;
  section: string;
  quote: string;
  status: CheckStatus;
  evidence: string;
  files: string[];
}

export interface Holding {
  label: string;
  count: number;
  files: string[];
  examples?: string[];
  /** Which script produced this holding, e.g. "spotify.py" or the
   *  agent-written "read_ads_targeting.py". */
  parsedBy?: string;
}

export interface ReportScore {
  found: number;
  missing: number;
  unclear: number;
  total: number;
}

export interface Report {
  company: string;
  law: Law;
  createdAt: string;
  export: {
    fileName: string;
    sizeBytes: number;
    fileCount: number;
    folders: number;
  };
  policy: {
    url: string;
    versionDate?: string;
    sections: number;
    /** False when the policy could not be fetched (spec §10.6). */
    fetched: boolean;
    /** Privacy contact from the policy, for the letter's To line (§9). */
    contactEmail?: string;
  };
  score: ReportScore;
  article15: Article15Check[];
  policyChecks: PolicyCheck[];
  holdings: Holding[];
  /** Plain-language notes, e.g. when the agent was unavailable or hit
   *  a limit. Omitted when empty. An extension beyond spec §8; the
   *  Report screen renders them as a muted notice. */
  notes?: string[];
}
