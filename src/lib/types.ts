export type Direction = "outflow" | "inflow";
export type LineKind = "regular" | "card_link" | "pix_link";

export type CardTxType =
  | "one_off"
  | "installment"
  | "subscription"
  | "payment"
  | "credit";

export interface Category {
  id: string;
  name: string;
  color: string | null;
}

export interface Card {
  id: string;
  name: string;
  bank: string; // picks the bill parser (see lib/card/parsers)
  last4: string | null;
}

export interface CardTransaction {
  id: string;
  year: number;
  month: number;
  description: string;
  tx_date: string | null;
  installment_current: number | null;
  installment_total: number | null;
  amount: number;
  category_id: string | null;
  category_name: string | null;
  cardholder_id: string | null;
  type: CardTxType;
  /** True for virtual rows shown in projected future months (not stored). */
  projected?: boolean;
}

export interface PixEntry {
  id: string;
  year: number;
  month: number;
  tx_date: string; // ISO date "YYYY-MM-DD"
  recipient: string | null;
  amount: number;
  category_id: string | null;
  category_name: string | null;
}

export interface CashFlowLine {
  id: string;
  name: string;
  direction: Direction;
  kind: LineKind;
  sort_order: number;
  active: boolean;
  /** For card_link lines: the card whose monthly total auto-fills this line. */
  card_id: string | null;
}

export interface CashFlowEntry {
  line_id: string;
  year: number;
  month: number; // 1-12
  amount: number;
  note: string | null;
}

export interface InvestmentEntry {
  year: number;
  month: number; // 1-12
  deposit: number;
  withdrawal: number;
  yield_amount: number;
}

export interface OpeningBalance {
  year: number;
  checking: number;
  invested: number;
}

/** Everything needed to render one year of the cash-flow grid. */
export interface CashFlowYear {
  year: number;
  lines: CashFlowLine[];
  /** amounts[lineId][monthIndex 0-11] */
  amounts: Record<string, number[]>;
  investments: {
    deposit: number[];
    withdrawal: number[];
    yield: number[];
  };
  opening: OpeningBalance;
  availableYears: number[];
}
