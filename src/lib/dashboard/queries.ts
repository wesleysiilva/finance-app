import { createClient } from "@/lib/supabase/server";
import { getCashFlowYear } from "@/lib/cashflow/queries";
import { getPixYearByCategory } from "@/lib/pix/queries";
import { fetchAll } from "@/lib/supabase/paginate";

export interface MonthPoint {
  month: number; // 1-12
  outflow: number;
  inflow: number;
  net: number;
  balance: number; // running checking balance
}

export interface DashboardData {
  year: number;
  months: MonthPoint[];
  invested: number[]; // running total invested per month
  categories: { name: string; sum: number }[]; // card spend by category (year)
  pixCategories: { name: string; sum: number }[]; // Pix spend by category (year), summed separately from cards
  yearOutflow: number;
  yearInflow: number;
  yearNet: number;
  endBalance: number;
  endInvested: number;
  availableYears: number[];
}

export async function getDashboardData(year: number): Promise<DashboardData> {
  const cf = await getCashFlowYear(year);

  const months: MonthPoint[] = [];
  let balance = cf.opening.checking;
  for (let m = 0; m < 12; m++) {
    let outflow = 0;
    let inflow = 0;
    for (const line of cf.lines) {
      const v = cf.amounts[line.id]?.[m] ?? 0;
      if (line.direction === "outflow") outflow += v;
      else inflow += v;
    }
    const net = inflow - outflow;
    balance += net;
    months.push({ month: m + 1, outflow, inflow, net, balance });
  }

  const invested: number[] = [];
  let inv = cf.opening.invested;
  for (let m = 0; m < 12; m++) {
    inv += cf.investments.deposit[m] + cf.investments.yield[m] - cf.investments.withdrawal[m];
    invested.push(inv);
  }

  // Card spend by category across the year (exclude payments/credits).
  const supabase = await createClient();
  const data = await fetchAll<unknown>((from, to) =>
    supabase
      .from("card_transactions")
      .select("amount,type,categories(name)")
      .eq("year", year)
      .range(from, to) as unknown as PromiseLike<{ data: unknown[] | null; error: unknown }>,
  );
  const catMap = new Map<string, number>();
  for (const r of data as unknown as {
    amount: number;
    type: string;
    categories: { name: string } | { name: string }[] | null;
  }[]) {
    if (r.type === "payment" || r.type === "credit") continue;
    const name =
      (Array.isArray(r.categories) ? r.categories[0]?.name : r.categories?.name) ??
      "Uncategorized";
    catMap.set(name, (catMap.get(name) ?? 0) + Number(r.amount));
  }
  const categories = [...catMap.entries()]
    .map(([name, sum]) => ({ name, sum }))
    .sort((a, b) => b.sum - a.sum);

  // Pix spend by category — summed independently from cards (never combined).
  const pixCategories = await getPixYearByCategory(year);

  const yearOutflow = months.reduce((a, x) => a + x.outflow, 0);
  const yearInflow = months.reduce((a, x) => a + x.inflow, 0);

  return {
    year,
    months,
    invested,
    categories,
    pixCategories,
    yearOutflow,
    yearInflow,
    yearNet: yearInflow - yearOutflow,
    endBalance: months[11]?.balance ?? cf.opening.checking,
    endInvested: invested[11] ?? cf.opening.invested,
    availableYears: cf.availableYears,
  };
}
