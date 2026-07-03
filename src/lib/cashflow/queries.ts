import { createClient } from "@/lib/supabase/server";
import { getCardMonthlyTotalsByCard } from "@/lib/card/summaries";
import { getPixMonthlyTotals } from "@/lib/pix/queries";
import type { CashFlowLine, CashFlowYear } from "@/lib/types";

const EMPTY_12 = () => Array<number>(12).fill(0);

/** Load one full year of cash-flow data for the current user. */
export async function getCashFlowYear(year: number): Promise<CashFlowYear> {
  const supabase = await createClient();

  const [linesRes, entriesRes, invRes, openingRes, yearsRes, cardTotalsByCard, pixTotals] =
    await Promise.all([
      supabase
        .from("cash_flow_lines")
        .select("id,name,direction,kind,sort_order,active,card_id")
        .order("direction", { ascending: false }) // outflow first
        // Card lines first within a section: 'card_link' < 'regular' alphabetically.
        .order("kind", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("cash_flow_entries")
        .select("line_id,month,amount")
        .eq("year", year),
      supabase
        .from("investment_entries")
        .select("month,deposit,withdrawal,yield_amount")
        .eq("year", year),
      supabase
        .from("opening_balances")
        .select("year,checking,invested")
        .eq("year", year)
        .maybeSingle(),
      supabase.from("cash_flow_entries").select("year"),
      // Pre-aggregated card totals per month, PER CARD (card_month_summaries).
      getCardMonthlyTotalsByCard(year),
      // Monthly Pix totals for the single 'Pix' line.
      getPixMonthlyTotals(year),
    ]);

  const lines = (linesRes.data ?? []) as CashFlowLine[];

  const amounts: Record<string, number[]> = {};
  for (const line of lines) amounts[line.id] = EMPTY_12();
  for (const e of entriesRes.data ?? []) {
    if (!amounts[e.line_id]) amounts[e.line_id] = EMPTY_12();
    amounts[e.line_id][e.month - 1] = Number(e.amount);
  }

  // Auto-fill each card-linked line from ITS card's pre-computed monthly total,
  // and the single Pix line from the monthly Pix totals.
  for (const line of lines) {
    if (line.kind === "card_link" && line.card_id) {
      amounts[line.id] = cardTotalsByCard.get(line.card_id) ?? EMPTY_12();
    } else if (line.kind === "pix_link") {
      amounts[line.id] = pixTotals;
    }
  }

  const investments = {
    deposit: EMPTY_12(),
    withdrawal: EMPTY_12(),
    yield: EMPTY_12(),
  };
  for (const i of invRes.data ?? []) {
    investments.deposit[i.month - 1] = Number(i.deposit);
    investments.withdrawal[i.month - 1] = Number(i.withdrawal);
    investments.yield[i.month - 1] = Number(i.yield_amount);
  }

  const yearSet = new Set<number>([year]);
  for (const r of yearsRes.data ?? []) yearSet.add(r.year);
  const availableYears = [...yearSet].sort((a, b) => b - a);

  return {
    year,
    lines,
    amounts,
    investments,
    opening: openingRes.data
      ? {
          year: openingRes.data.year,
          checking: Number(openingRes.data.checking),
          invested: Number(openingRes.data.invested),
        }
      : { year, checking: 0, invested: 0 },
    availableYears,
  };
}
