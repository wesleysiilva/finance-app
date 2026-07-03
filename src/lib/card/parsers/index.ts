// Bill-parser registry. Selects a parser by `card.bank`.
//
// To support a new bank:
//   1. Create `parsers/<bank>.ts` exporting a `BillParser` (see santander.ts,
//      or `_template.ts` for a skeleton).
//   2. Register it in PARSERS below.
// Nothing else changes — the import UI, projection, and summaries are all
// bank-agnostic (they consume NormalizedTransaction[]).

import { santanderParser } from "./santander";
import type { BillParser } from "./types";

export type { BillParser, NormalizedTransaction, ParsedBill, PdfPage, PdfToken, TxType } from "./types";

const PARSERS: Record<string, BillParser> = {
  [santanderParser.bank]: santanderParser,
  // [nubankParser.bank]: nubankParser,   ← add future banks here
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
