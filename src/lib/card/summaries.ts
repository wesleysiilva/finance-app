import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";

interface SummaryRow {
  year: number;
  month: number;
  total: number;
  installments: number;
  subscriptions: number;
  is_statement: boolean;
}

/**
 * Per-month card total for a year, read from the pre-aggregated
 * card_month_summaries table (maintained by DB triggers).
 *  - real statement month → its total (subscriptions already included);
 *  - projected/empty future month → materialized installments + the recurring
 *    subscription baseline from the latest imported bill.
 * Falls back to aggregating card_transactions if the summary table is absent
 * (migration 0006 not applied yet).
 */
export async function getCardMonthlyTotals(year: number): Promise<number[]> {
  const supabase = await createClient();
  const totals = Array<number>(12).fill(0);

  try {
    const [yearRes, lastRes] = await Promise.all([
      supabase
        .from("card_month_summaries")
        .select("month,total,installments,subscriptions,is_statement")
        .eq("year", year),
      supabase
        .from("card_month_summaries")
        .select("year,month,subscriptions")
        .eq("is_statement", true)
        .order("year", { ascending: false })
        .order("month", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (yearRes.error) throw yearRes.error;

    const byMonth = new Map<number, SummaryRow>();
    for (const s of (yearRes.data ?? []) as SummaryRow[]) byMonth.set(s.month, s);
    const lastPeriod = lastRes.data
      ? lastRes.data.year * 12 + (lastRes.data.month - 1)
      : -Infinity;
    const baseline = lastRes.data ? Number(lastRes.data.subscriptions) : 0;

    for (let m = 1; m <= 12; m++) {
      const s = byMonth.get(m);
      const period = year * 12 + (m - 1);
      if (!s) totals[m - 1] = period > lastPeriod ? baseline : 0;
      else if (s.is_statement) totals[m - 1] = Number(s.total);
      else totals[m - 1] = Number(s.installments) + (period > lastPeriod ? baseline : 0);
    }
    return totals;
  } catch {
    // Fallback: aggregate from transactions (pre-migration).
    return fallbackFromTransactions(year);
  }
}

async function fallbackFromTransactions(year: number): Promise<number[]> {
  const supabase = await createClient();
  const rows = await fetchAll<{ year: number; month: number; amount: number; type: string }>(
    (from, to) =>
      supabase.from("card_transactions").select("year,month,amount,type").range(from, to),
  );
  const period = (y: number, m: number) => y * 12 + (m - 1);
  const nonInst = rows.filter((r) => r.type !== "installment");
  let lastPeriod = -Infinity;
  let baseline = 0;
  if (nonInst.length > 0) {
    lastPeriod = Math.max(...nonInst.map((r) => period(r.year, r.month)));
    const ly = Math.floor(lastPeriod / 12);
    const lm = (lastPeriod % 12) + 1;
    baseline = rows
      .filter((r) => r.type === "subscription" && r.year === ly && r.month === lm)
      .reduce((a, r) => a + Number(r.amount), 0);
  }
  const totals = Array<number>(12).fill(0);
  for (let m = 1; m <= 12; m++) {
    const monthRows = rows.filter((r) => r.year === year && r.month === m);
    const p = period(year, m);
    const hasNonInst = monthRows.some((r) => r.type !== "installment");
    const sum = monthRows.reduce((a, r) => a + Number(r.amount), 0);
    totals[m - 1] = hasNonInst ? sum : sum + (p > lastPeriod ? baseline : 0);
  }
  return totals;
}
