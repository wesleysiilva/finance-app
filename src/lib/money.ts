// BRL amounts, English (en-US) number formatting → "R$1,234.56".
const BRL = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "BRL",
});

const BRL_SIGNED = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "BRL",
  signDisplay: "exceptZero",
});

export function formatMoney(value: number | null | undefined): string {
  return BRL.format(value ?? 0);
}

export function formatMoneySigned(value: number | null | undefined): string {
  return BRL_SIGNED.format(value ?? 0);
}

/** Parse a user-typed amount ("1,234.56" or "1234.5" or "") into a number. */
export function parseMoney(input: string): number {
  const cleaned = input.replace(/[^0-9.-]/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

export const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
