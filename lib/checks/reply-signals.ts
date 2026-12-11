// lib/checks/reply-signals.ts — extract Article 15 signals from the
// reply's cover letter (spec §5.1).
//
// The sandbox-side script (lib/parsers/reply_scan.py) only finds and
// reads the cover files; THE RULES live here, in TypeScript, so they are
// unit-testable and judges can read them. The cover text is the reply
// itself (a few kilobytes) — it is never logged (spec §7).
//
// The rules are deliberately conservative: a signal is true only when
// the wording is explicit. Vague wording ("trusted partners") counts
// against the company, per spec §5.1 (vague words like "partners" alone
// mean the recipients check is missing).

export interface ReplyTextSignals {
  purposesStated: boolean;
  categoriesListed: boolean;
  recipientsNamed: boolean;
  recipientsCategoriesSpecific: boolean;
  recipientsVagueOnly: boolean;
  /** The vague phrase quoted, e.g. "trusted partners". */
  recipientsVaguePhrase?: string;
  retentionStated: boolean;
  sourceStated: boolean;
  automatedStated: boolean;
  automatedLogicExplained: boolean;
  rightsRectify: boolean;
  rightsErase: boolean;
  rightsRestrict: boolean;
  rightsObject: boolean;
  rightsComplain: boolean;
  transfersMentioned: boolean;
  transfersSafeguardsStated: boolean;
}

export function emptyReplySignals(): ReplyTextSignals {
  return {
    purposesStated: false,
    categoriesListed: false,
    recipientsNamed: false,
    recipientsCategoriesSpecific: false,
    recipientsVagueOnly: false,
    retentionStated: false,
    sourceStated: false,
    automatedStated: false,
    automatedLogicExplained: false,
    rightsRectify: false,
    rightsErase: false,
    rightsRestrict: false,
    rightsObject: false,
    rightsComplain: false,
    transfersMentioned: false,
    transfersSafeguardsStated: false,
  };
}

/** Split text into sentences (naive, but enough for cover letters). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractReplySignals(coverText: string): ReplyTextSignals {
  const text = coverText.replace(/\s+/g, " ");
  const signals = emptyReplySignals();
  const sents = sentences(text);

  signals.purposesStated =
    /why (we|tunewave) (use|process)|we use your data to|purposes? of (the )?(processing|use)/i.test(
      text,
    );
  signals.categoriesListed =
    /what is in this export|categories of (personal )?data|kinds of (personal )?data|what (personal )?data we (hold|have|collect)/i.test(
      text,
    );

  const shareSentences = sents.filter((s) => /\bshar(e|es|ing|ed)\b/i.test(s));
  for (const s of shareSentences) {
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) {
      signals.recipientsNamed = true;
    }
    if (/categor(?:y|ies) of recipients/i.test(s)) {
      signals.recipientsCategoriesSpecific = true;
    }
    const vague = s.match(
      /trusted partners|third part(?:y|ies)|service providers|business partners/gi,
    );
    if (vague) {
      signals.recipientsVagueOnly = true;
      signals.recipientsVaguePhrase ??= vague[0].toLowerCase();
    }
  }

  signals.retentionStated =
    /(keep|retain|store|stored|storage)[^.]{0,100}(\d+\s*(day|week|month|year)s?|as long as|criteria|until you)/i.test(
      text,
    );
  signals.sourceStated =
    /where (we|tunewave) (got|obtained|collected)|source of (your|the) data|obtained (your|the) data from|collected (your|the) data from|data (we|tunewave) (got|obtained|received) from/i.test(
      text,
    );
  signals.automatedStated =
    /automated decision-making|automated decisions|profiling is (not )?used|we (do not|don't) use (automated|profiling)|no automated decision/i.test(
      text,
    );
  signals.automatedLogicExplained =
    /logic (involved|behind)|how (we|the) (decide|profile|infer)|meaningful information about the logic/i.test(
      text,
    );
  signals.rightsRectify = /rectif/i.test(text);
  signals.rightsErase = /eras/i.test(text);
  signals.rightsRestrict = /restrict/i.test(text);
  signals.rightsObject = /right to object|object to (the )?processing/i.test(text);
  signals.rightsComplain =
    /complain/i.test(text) && /supervisory authority/i.test(text);
  signals.transfersMentioned =
    /transfer(s|red)? (to|in) (countries outside|another country|outside (the )?(eu|eea|your country))|third countr/i.test(
      text,
    );
  signals.transfersSafeguardsStated =
    /safeguards? (for|approved|in place)|standard contractual clauses|adequacy decision/i.test(
      text,
    );
  return signals;
}
