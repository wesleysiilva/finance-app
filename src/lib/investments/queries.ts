import { createClient } from "@/lib/supabase/server";

const EMPTY_12 = () => Array<number>(12).fill(0);

export interface InvestmentYear {
  year: number;
  deposit: number[];
  withdrawal: number[];
  yield: number[];
  openingInvested: number;
  availableYears: number[];
}

export async function getInvestmentYear(year: number): Promise<InvestmentYear> {
  const supabase = await createClient();

  const [invRes, openingRes, yearsRes] = await Promise.all([
    supabase
      .from("investment_entries")
      .select("month,deposit,withdrawal,yield_amount")
      .eq("year", year),
    supabase
      .from("opening_balances")
      .select("invested")
      .eq("year", year)
      .maybeSingle(),
    supabase.from("investment_entries").select("year"),
  ]);

  const deposit = EMPTY_12();
  const withdrawal = EMPTY_12();
  const yieldArr = EMPTY_12();
  for (const i of invRes.data ?? []) {
    deposit[i.month - 1] = Number(i.deposit);
    withdrawal[i.month - 1] = Number(i.withdrawal);
    yieldArr[i.month - 1] = Number(i.yield_amount);
  }

  const yearSet = new Set<number>([year]);
  for (const r of yearsRes.data ?? []) yearSet.add(r.year);

  return {
    year,
    deposit,
    withdrawal,
    yield: yieldArr,
    openingInvested: openingRes.data ? Number(openingRes.data.invested) : 0,
    availableYears: [...yearSet].sort((a, b) => b - a),
  };
}
