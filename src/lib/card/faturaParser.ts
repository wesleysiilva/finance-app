// Backward-compat shim. The Santander parser now lives in `parsers/santander.ts`
// behind the bank-agnostic `BillParser` interface (see parsers/index.ts). This
// re-export keeps the dev test scripts (scripts/*.mjs) working; app code should
// import from `@/lib/card/parsers` and route via `getParser(card.bank)`.
import { santanderParser } from "@/lib/card/parsers/santander";

export type {
  PdfToken,
  PdfPage as FaturaPage,
  NormalizedTransaction as ParsedTransaction,
  ParsedBill,
  TxType as ParsedType,
} from "@/lib/card/parsers/types";

export const parseFatura = santanderParser.parse;
