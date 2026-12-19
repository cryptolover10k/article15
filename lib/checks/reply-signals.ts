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
// mean the recipients check is missing). But explicit plain-English
// wording counts too: a complete reply must not score "missing" just
// because it avoided legal phrasing (50-scenario feedback, 2026-12-19,
// findings B02–B09).

export interface ReplyTextSignals {
  purposesStated: boolean;
  categoriesListed: boolean;
  recipientsNamed: boolean;
  recipientsCategoriesSpecific: boolean;
  recipientsVagueOnly: boolean;
  /** The vague phrase quoted, e.g. "trusted partners". */
  recipientsVaguePhrase?: string;
  /** The reply explicitly says data is shared with no one. That answers
   *  Art. 15(1)(c) — recipients: none — so it counts as stated, with
   *  evidence wording that says what was actually claimed. */
  recipientsNoneStated: boolean;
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
    recipientsNoneStated: false,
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
    /why (we|tunewave) (use|process|collect)|we use your data to|purposes? of (the )?(processing|use)|purposes? for which|(process|use|using|collect) your (personal )?(data|information) (to|for|so that|in order to)|(data|information) (is|are) (used|processed) (to|for)/i.test(
      text,
    );
  signals.categoriesListed =
    /what is in this export|categories of (personal )?data|kinds of (personal )?data|types of (personal )?data|what (personal )?(data|information) we (hold|have|collect|store)|(this|the) export (contains|includes)|following categories/i.test(
      text,
    );

  // "We do not share your data with anyone" answers Art. 15(1)(c):
  // the recipients are none. Recorded as its own signal so the check
  // can say what was claimed instead of pretending someone was named.
  signals.recipientsNoneStated =
    /(do not|don't|does not|never|will not|won't) share|shar(e|es|ed|ing) (your )?(data |information )?(with )?(no one|nobody|none)\b|not shared with (anyone|anybody|third part)/i.test(
      text,
    );

  const shareSentences = sents.filter((s) => /\bshar(e|es|ing|ed)\b/i.test(s));
  for (const s of shareSentences) {
    // An email address in a share sentence names a recipient only when
    // the sentence actually affirms sharing and the address is not the
    // company's own contact inbox. "We do not share your data with
    // anyone; questions go to privacy@…" names nobody (finding B06),
    // while "We share your data with Acme Analytics Ltd
    // (privacy@acme.example)" does name one.
    const negated =
      /(do not|don't|does not|never|will not|won't|not) share|shar(e|es|ed|ing) (your )?(data |information )?(with )?(no one|nobody|none)\b/i.test(
        s,
      );
    if (!negated) {
      const emails =
        s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      const contactLocal =
        /^(privacy|dpo|data[.-]?protection|contact|support|hello|info|legal|gdpr|rights|help|admin|team)\b/i;
      const contactFraming =
        /questions|contact|write to|email us|reach us|get in touch|enquiries|inquiries/i.test(
          s,
        );
      if (
        emails.some(
          (e) => !(contactFraming && contactLocal.test(e.split("@")[0])),
        )
      ) {
        signals.recipientsNamed = true;
      }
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

  // Art. 15(1)(d) asks for a period or the criteria used to set one.
  // "As long as necessary" restates the necessity principle and gives
  // neither, so it does not count (finding B04 — a judgment call,
  // recorded in docs/FEEDBACK-50-SCENARIOS.md). "As long as your
  // account exists" is a criterion and does count.
  signals.retentionStated =
    /(keep|retain|store|stored|storage|delete|deleted|erase|erased|remove|removed)[^.]{0,100}(\d+\s*(day|week|month|year)s?|criteria|until you|as long as (your|the) account|as long as you (have|keep|use)|while your account|for the (duration|life) of your account)/i.test(
      text,
    );
  signals.sourceStated =
    /where (we|tunewave) (got|obtained|collected)|source of (your|the|this) (data|information)|obtained (your|the) data from|collected (your|the) data from|data (we|tunewave) (got|obtained|received) from|(data|information|labels|traits) [^.]{0,60}came from|came from (our|third|advertising|data brokers?|partners|providers)|received (it|this|that|your data|information) from|provided (to us )?by (third|our|advertising|data)/i.test(
      text,
    );
  // "Profiling" the activity counts; a "taste profile" existing in the
  // export does not — the reply still has to say whether profiling is
  // used (that distinction is what keeps the seed's automated row
  // missing, honestly).
  signals.automatedStated =
    /automated decision-making|automated decisions?|\bprofiling\b|we profile (you|your)|we (do not|don't|never) (use|do) (automated|profiling)|no (automated decision|profiling)/i.test(
      text,
    );
  signals.automatedLogicExplained =
    /logic (involved|behind)|how (we|the) (decide|profile|infer)|meaningful information about the logic|how (our|the) (recommendations?|profiling|algorithm) works?/i.test(
      text,
    );
  signals.rightsRectify =
    /rectif|correct[^.]{0,40}\b(data|information|details|records?)\b|correction/i.test(
      text,
    );
  signals.rightsErase =
    /eras|delete (your|the) (data|information|account)|deletion|right to be forgotten/i.test(
      text,
    );
  signals.rightsRestrict = /restrict/i.test(text);
  signals.rightsObject = /\bobject(ion)?\b/i.test(text);
  signals.rightsComplain =
    /complain/i.test(text) &&
    /supervisory authority|data protection authority|information commissioner|\bico\b|regulator|ombudsman/i.test(
      text,
    );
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
