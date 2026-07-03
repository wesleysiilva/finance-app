import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import type { CardTransaction, Category } from "@/lib/types";

interface CardRow {
  id: string;
  year: number;
  month: number;
  description: string;
  tx_date: string | null;
  installment_current: number | null;
  installment_total: number | null;
  amount: number;
  category_id: string | null;
  cardholder_id: string | null;
  type: CardTransaction["type"];
  categories: { name: string } | null;
}

function mapRow(r: CardRow): CardTransaction {
  return {
    id: r.id,
    year: r.year,
    month: r.month,
    description: r.description,
    tx_date: r.tx_date,
    installment_current: r.installment_current,
    installment_total: r.installment_total,
    amount: Number(r.amount),
    category_id: r.category_id,
    category_name: r.categories?.name ?? null,
    cardholder_id: r.cardholder_id,
    type: r.type,
  };
}

export interface CardMonth {
  year: number;
  month: number;
  transactions: CardTransaction[];
  /**
   * Virtual subscription rows shown (read-only) in projected future months.
   * Subscriptions never end, so they're carried forward from the latest
   * imported bill rather than materialized — cancelling one (removing it from
   * the latest bill) makes it disappear from all future months automatically.
   */
  projectedSubscriptions: CardTransaction[];
  categories: Category[];
  availableYears: number[];
  /** The bill's own stated total for this month, if a bill was imported. */
  statementTotal: number | null;
}

const periodOf = (t: { year: number; month: number }) => t.year * 12 + (t.month - 1);

/** Latest statement month that had a bill imported for a card (else the latest
 *  month with any real charge; else null). Used to pick the default Card view. */
export async function getLatestStatementPeriod(
  cardId: string,
): Promise<{ year: number; month: number } | null> {
  const supabase = await createClient();
  try {
    const { data } = await supabase
      .from("card_statements")
      .select("year,month")
      .eq("card_id", cardId)
      .order("year", { ascending: false })
      .order("month", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) return { year: data.year, month: data.month };
  } catch {
    // card_statements not present — fall through
  }
  // Fallback: latest month that has a non-installment row (a real import).
  const { data } = await supabase
    .from("card_transactions")
    .select("year,month,type")
    .eq("card_id", cardId)
    .neq("type", "installment")
    .order("year", { ascending: false })
    .order("month", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? { year: data.year, month: data.month } : null;
}

const SELECT =
  "id,year,month,description,tx_date,installment_current,installment_total,amount,category_id,cardholder_id,type,categories(name)";

export async function getCardMonth(
  cardId: string,
  year: number,
  month: number,
): Promise<CardMonth> {
  const supabase = await createClient();

  const [txRes, catRes, allData] = await Promise.all([
    supabase
      .from("card_transactions")
      .select(SELECT)
      .eq("card_id", cardId)
      .eq("year", year)
      .eq("month", month)
      .order("type", { ascending: true })
      .order("tx_date", { ascending: true }),
    supabase.from("categories").select("id,name,color").order("name"),
    // Paginated — one card's history can still exceed the 1000-row cap.
    fetchAll<CardRow>((from, to) =>
      supabase.from("card_transactions").select(SELECT).eq("card_id", cardId).range(from, to) as unknown as PromiseLike<{ data: CardRow[] | null; error: unknown }>,
    ),
  ]);

  const transactions = ((txRes.data as unknown as CardRow[]) ?? []).map(mapRow);
  const all = allData.map(mapRow);

  // Carry subscriptions forward from the latest imported bill into projected
  // future months (installments are already materialized as real rows).
  const nonInstallment = all.filter((t) => t.type !== "installment");
  const period = periodOf({ year, month });
  const isRealStatement = transactions.some((t) => t.type !== "installment");
  let projectedSubscriptions: CardTransaction[] = [];
  if (nonInstallment.length > 0 && !isRealStatement) {
    const lastPeriod = Math.max(...nonInstallment.map(periodOf));
    if (period > lastPeriod) {
      const ly = Math.floor(lastPeriod / 12);
      const lm = (lastPeriod % 12) + 1;
      projectedSubscriptions = all
        .filter((t) => t.type === "subscription" && t.year === ly && t.month === lm)
        .map((s) => ({
          ...s,
          id: `proj-sub-${s.id}-${year}-${month}`,
          year,
          month,
          projected: true,
        }));
    }
  }

  const yearSet = new Set<number>([year]);
  for (const t of all) yearSet.add(t.year);

  // Bill's own total for this month (best-effort — table may not exist yet).
  let statementTotal: number | null = null;
  try {
    const { data } = await supabase
      .from("card_statements")
      .select("statement_total")
      .eq("card_id", cardId)
      .eq("year", year)
      .eq("month", month)
      .maybeSingle();
    if (data?.statement_total != null) statementTotal = Number(data.statement_total);
  } catch {
    // ignore
  }

  return {
    year,
    month,
    transactions,
    projectedSubscriptions,
    categories: (catRes.data as Category[]) ?? [],
    availableYears: [...yearSet].sort((a, b) => b - a),
    statementTotal,
  };
}

// --- Projection engine ------------------------------------------------------
// Replicates the spreadsheet QUERY: from the most recent actual month at or
// before the target, carry running installments forward (current+1 while
// current != total) and repeat subscriptions. Chains across intermediate
// months so it works several months ahead.
export function projectMonth(
  all: CardTransaction[],
  year: number,
  month: number,
): CardTransaction[] {
  const key = (y: number, m: number) => y * 12 + (m - 1);
  const target = key(year, month);

  const byPeriod = new Map<number, CardTransaction[]>();
  for (const t of all) {
    const k = key(t.year, t.month);
    if (!byPeriod.has(k)) byPeriod.set(k, []);
    byPeriod.get(k)!.push(t);
  }

  // Find the latest actual month strictly before the target.
  const priorKeys = [...byPeriod.keys()].filter((k) => k < target).sort((a, b) => a - b);
  if (priorKeys.length === 0) return [];
  const baseKey = priorKeys[priorKeys.length - 1];
  let base = byPeriod.get(baseKey)!;

  // Roll forward one month at a time until we reach the target.
  for (let k = baseKey + 1; k <= target; k++) {
    const y = Math.floor(k / 12);
    const m = (k % 12) + 1;
    base = rollForward(base, y, m);
  }
  return base;
}

function rollForward(
  rows: CardTransaction[],
  year: number,
  month: number,
): CardTransaction[] {
  const out: CardTransaction[] = [];
  for (const t of rows) {
    if (t.type === "installment") {
      if (
        t.installment_current != null &&
        t.installment_total != null &&
        t.installment_current < t.installment_total
      ) {
        out.push({
          ...t,
          id: `proj-${t.id}-${year}-${month}`,
          year,
          month,
          installment_current: t.installment_current + 1,
        });
      }
    } else if (t.type === "subscription") {
      out.push({ ...t, id: `proj-${t.id}-${year}-${month}`, year, month });
    }
    // one_off / payment / credit are not carried forward.
  }
  return out;
}
