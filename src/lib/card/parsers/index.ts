// Bill-parser registry. Selects a parser by `card.bank`.
//
// To support a new bank:
//   1. Create `parsers/<bank>.ts` exporting a `BillParser` (see santander.ts,
//      or `_template.ts` for a skeleton).
//   2. Register it in PARSERS below.
// Nothing else changes — the import UI, projection, and summaries are all
// bank-agnostic (they consume NormalizedTransaction[]).

import { santanderParser } from "./santander";
import { nubankParser } from "./nubank";
import type { BillParser, PdfPage } from "./types";

export type { BillParser, NormalizedTransaction, ParsedBill, PdfPage, PdfToken, TxType } from "./types";

const PARSERS: Record<string, BillParser> = {
  [santanderParser.bank]: santanderParser,
  [nubankParser.bank]: nubankParser,
  // ← add future banks here
};

// Banks available for the "bank" picker when creating a card.
export const BANKS: { bank: string; label: string }[] = Object.values(PARSERS).map(
  (p) => ({ bank: p.bank, label: p.label }),
);

// The default bank when none is specified (also the safe fallback).
export const DEFAULT_BANK = santanderParser.bank;

export function getParser(bank: string): BillParser {
  return PARSERS[bank] ?? santanderParser;
}

// Sniff the bill's content and return the parser whose bank it looks like
// (null if none match). Lets an upload route to the right service regardless
// of the card's configured bank.
export function detectBank(pages: PdfPage[]): BillParser | null {
  for (const p of Object.values(PARSERS)) {
    if (p.detect?.(pages)) return p;
  }
  return null;
}
