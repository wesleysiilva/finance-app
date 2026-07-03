import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";

interface SummaryRow {
  card_id: string;
  year: number;
  month: number;
  total: number;
  installments: number;
  subscriptions: number;
  is_statement: boolean;
}

/**
 * Per-month card total for a year, PER CARD, read from the pre-aggregated
 * card_month_summaries table (maintained by DB triggers). For each card:
 *  - real statement month → its total (subscriptions already included);
 *  - projected/empty future month → materialized installments + the recurring
 *    subscription baseline from that card's latest imported bill.
 * Returns Map<card_id, number[12]>. Falls back to aggregating card_transactions
 * if the summary table is absent (migration 0006/0007 not applied yet).
 */
export async function getCardMonthlyTotalsByCard(
  year: number,
): Promise<Map<string, number[]>> {
  const supabase = await createClient();

  try {
    // All summaries for the year + every statement row (to find each card's
    // latest bill → its subscription baseline and cut-off period).
    const [yearRes, stmtRes] = await Promise.all([
      supabase
        .from("card_month_summaries")
        .select("card_id,month,total,installments,subscriptions,is_statement")
        .eq("year", year),
      supabase
        .from("card_month_summaries")
        .select("card_id,year,month,subscriptions")
        .eq("is_statement", true),
    ]);
    if (yearRes.error) throw yearRes.error;
    if (stmtRes.error) throw stmtRes.error;

    // Latest statement period + baseline subscriptions, per card.
    const latest = new Map<string, { period: number; baseline: number }>();
    for (const s of (stmtRes.data ?? []) as SummaryRow[]) {
      const period = s.year * 12 + (s.month - 1);
      const prev = latest.get(s.card_id);
      if (!prev || period > prev.period) {
        latest.set(s.card_id, { period, baseline: Number(s.subscriptions) });
      }
    }

    // Year summaries grouped by card.
    const byCard = new Map<string, Map<number, SummaryRow>>();
    const cardIds = new Set<string>([...latest.keys()]);
    for (const s of (yearRes.data ?? []) as SummaryRow[]) {
      cardIds.add(s.card_id);
      const m = byCard.get(s.card_id) ?? new Map<number, SummaryRow>();
      m.set(s.month, s);
      byCard.set(s.card_id, m);
    }

    const out = new Map<string, number[]>();
    for (const cardId of cardIds) {
      const months = byCard.get(cardId) ?? new Map<number, SummaryRow>();
      const l = latest.get(cardId);
      const lastPeriod = l ? l.period : -Infinity;
      const baseline = l ? l.baseline : 0;
      const totals = Array<number>(12).fill(0);
      for (let m = 1; m <= 12; m++) {
        const s = months.get(m);
        const period = year * 12 + (m - 1);
        if (!s) totals[m - 1] = period > lastPeriod ? baseline : 0;
        else if (s.is_statement) totals[m - 1] = Number(s.total);
        else totals[m - 1] = Number(s.installments) + (period > lastPeriod ? baseline : 0);
      }
      out.set(cardId, totals);
    }
    return out;
  } catch {
    // Fallback: aggregate from transactions (pre-migration).
    return fallbackFromTransactions(year);
  }
}

async function fallbackFromTransactions(year: number): Promise<Map<string, number[]>> {
  const supabase = await createClient();
  const rows = await fetchAll<{ card_id: string; year: number; month: number; amount: number; type: string }>(
    (from, to) =>
      supabase.from("card_transactions").select("card_id,year,month,amount,type").range(from, to),
  );
  const period = (y: number, m: number) => y * 12 + (m - 1);
  const out = new Map<string, number[]>();
  const cardIds = new Set(rows.map((r) => r.card_id));

  for (const cardId of cardIds) {
    const cardRows = rows.filter((r) => r.card_id === cardId);
    const nonInst = cardRows.filter((r) => r.type !== "installment");
    let lastPeriod = -Infinity;
    let baseline = 0;
    if (nonInst.length > 0) {
      lastPeriod = Math.max(...nonInst.map((r) => period(r.year, r.month)));
      const ly = Math.floor(lastPeriod / 12);
      const lm = (lastPeriod % 12) + 1;
      baseline = cardRows
        .filter((r) => r.type === "subscription" && r.year === ly && r.month === lm)
        .reduce((a, r) => a + Number(r.amount), 0);
    }
    const totals = Array<number>(12).fill(0);
    for (let m = 1; m <= 12; m++) {
      const monthRows = cardRows.filter((r) => r.year === year && r.month === m);
      const p = period(year, m);
      const hasNonInst = monthRows.some((r) => r.type !== "installment");
      const sum = monthRows.reduce((a, r) => a + Number(r.amount), 0);
      totals[m - 1] = hasNonInst ? sum : sum + (p > lastPeriod ? baseline : 0);
    }
    out.set(cardId, totals);
  }
  return out;
}
