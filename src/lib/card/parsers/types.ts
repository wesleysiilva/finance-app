// Bank-agnostic bill-parser contract. Every bank adapter implements `BillParser`
// and returns `NormalizedTransaction[]` in this shared shape, so everything
// downstream (import wizard, projection, summaries) is bank-independent.
//
// Adding a new bank = one new adapter file implementing `BillParser` + one line
// in the registry (parsers/index.ts). No changes to the import UI or projection.

export interface PdfToken {
  str: string;
  x: number;
  y: number;
}

// A single PDF page as normalized text tokens (produced by pdf.js in the
// browser and handed to the parser). No DOM/framework deps → unit-testable.
export interface PdfPage {
  width: number;
  tokens: PdfToken[];
}

// Direction/kind of a line, bank-agnostic:
//  - charge kinds: one_off | installment | subscription  (count toward spend)
//  - payment | credit                                     (excluded from spend)
export type TxType =
  | "one_off"
  | "installment"
  | "subscription"
  | "payment"
  | "credit";

export interface NormalizedTransaction {
  // Cardholder label as printed on the bill (a bill may list several holders
  // under one card; they are summed into the one card total downstream).
  cardholder: string | null;
  cardholderLast4: string | null;
  date: string | null; // "DD/MM" as printed on the bill
  description: string;
  installmentCurrent: number | null; // X in "X/Y"
  installmentTotal: number | null; // Y in "X/Y"
  amount: number; // BRL, negative for payments/credits
  type: TxType;
}

export interface ParsedBill {
  transactions: NormalizedTransaction[];
  statementTotal: number | null; // closing balance printed on the bill
  // Statement period month/year (the due-date month), used to default the
  // import target month so it doesn't fall on today's month.
  statementMonth: number | null;
  statementYear: number | null;
}

export interface BillParser {
  bank: string; // matches `cards.bank`; the registry key
  label: string; // human label shown in the UI ("Santander")
  parse(pages: PdfPage[]): ParsedBill;
  /**
   * Best-effort content sniff: does this PDF look like THIS bank's bill?
   * Used to auto-route an uploaded bill to the right parser regardless of the
   * card's configured bank. Should be cheap and specific (unique markers).
   */
  detect?(pages: PdfPage[]): boolean;
}
