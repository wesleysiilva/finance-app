// Skeleton for a new bank adapter. Copy to `<bank>.ts`, implement `parse`, and
// register it in `index.ts`. The parser receives normalized PDF tokens per page
// and must return NormalizedTransaction[] in the shared shape:
//   - charges (one_off | installment | subscription) count toward spend
//   - payments/credits are kept but flagged so downstream excludes them
//   - installment notation "X/Y" → installmentCurrent / installmentTotal
//   - multiple cardholders under one card are all returned; they get summed
//     into the single card total downstream
//
// See santander.ts for a complete reference implementation.

import type { BillParser, ParsedBill, PdfPage } from "./types";

function parse(pages: PdfPage[]): ParsedBill {
  void pages; // TODO: walk the tokens and build NormalizedTransaction[]
  throw new Error("Parser not implemented for this bank yet.");
}

export const templateParser: BillParser = {
  bank: "template",
  label: "Template (unimplemented)",
  parse,
};
