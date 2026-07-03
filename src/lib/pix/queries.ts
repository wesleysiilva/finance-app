import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import type { Category, PixEntry } from "@/lib/types";

interface PixRow {
  id: string;
  year: number;
  month: number;
  tx_date: string;
  recipient: string | null;
  amount: number;
  category_id: string | null;
  categories: { name: string } | null;
}

const SELECT = "id,year,month,tx_date,recipient,amount,category_id,categories(name)";

function mapRow(r: PixRow): PixEntry {
  return {
    id: r.id,
    year: r.year,
    month: r.month,
    tx_date: r.tx_date,
    recipient: r.recipient,
    amount: Number(r.amount),
    category_id: r.category_id,
    category_name: r.categories?.name ?? null,
  };
}

export interface PixMonth {
  year: number;
  month: number;
  entries: PixEntry[];
  categories: Category[];
  availableYears: number[];
}

/** All Pix entries for one month, plus the shared category list. */
export async function getPixMonth(year: number, month: number): Promise<PixMonth> {
  const supabase = await createClient();

  const [monthRes, catRes, yearRows] = await Promise.all([
    supabase
      .from("pix_entries")
      .select(SELECT)
      .eq("year", year)
      .eq("month", month)
      .order("tx_date", { ascending: true }),
    supabase.from("categories").select("id,name,color").order("name"),
    fetchAll<{ year: number }>((from, to) =>
      supabase.from("pix_entries").select("year").range(from, to),
    ),
  ]);

  const entries = ((monthRes.data as unknown as PixRow[]) ?? []).map(mapRow);
  const yearSet = new Set<number>([year]);
  for (const r of yearRows) yearSet.add(r.year);

  return {
    year,
    month,
    entries,
    categories: (catRes.data as Category[]) ?? [],
    availableYears: [...yearSet].sort((a, b) => b - a),
  };
}

/** Monthly Pix totals for a year (index 0 = January). Auto-fills the cash-flow
 *  "Pix" line, mirroring how card lines are filled. */
export async function getPixMonthlyTotals(year: number): Promise<number[]> {
  const supabase = await createClient();
  const rows = await fetchAll<{ month: number; amount: number }>((from, to) =>
    supabase.from("pix_entries").select("month,amount").eq("year", year).range(from, to),
  );
  const totals = Array<number>(12).fill(0);
  for (const r of rows) totals[r.month - 1] += Number(r.amount);
  return totals;
}

/** Pix spend grouped by category for the whole year (Dashboard widget). Summed
 *  independently from cards — categories are shared but totals never combine. */
export async function getPixYearByCategory(
  year: number,
): Promise<{ name: string; sum: number }[]> {
  const supabase = await createClient();
  const rows = await fetchAll<unknown>((from, to) =>
    supabase
      .from("pix_entries")
      .select("amount,categories(name)")
      .eq("year", year)
      .range(from, to) as unknown as PromiseLike<{ data: unknown[] | null; error: unknown }>,
  );
  const catMap = new Map<string, number>();
  for (const r of rows as { amount: number; categories: { name: string } | { name: string }[] | null }[]) {
    const name =
      (Array.isArray(r.categories) ? r.categories[0]?.name : r.categories?.name) ?? "Uncategorized";
    catMap.set(name, (catMap.get(name) ?? 0) + Number(r.amount));
  }
  return [...catMap.entries()].map(([name, sum]) => ({ name, sum })).sort((a, b) => b.sum - a.sum);
}
