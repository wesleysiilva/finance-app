"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return { supabase, userId: user.id };
}

// --- Set a single cell (line × month) --------------------------------------
const setEntrySchema = z.object({
  lineId: z.string().uuid(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  amount: z.number().finite(),
});

export async function setCashFlowEntry(input: z.infer<typeof setEntrySchema>) {
  const { lineId, year, month, amount } = setEntrySchema.parse(input);
  const { supabase, userId } = await requireUser();

  const { error } = await supabase.from("cash_flow_entries").upsert(
    { user_id: userId, line_id: lineId, year, month, amount },
    { onConflict: "line_id,year,month" },
  );
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
}

// --- Add / rename / delete a line ------------------------------------------
const addLineSchema = z.object({
  name: z.string().trim().min(1).max(80),
  direction: z.enum(["outflow", "inflow"]),
});

export async function addCashFlowLine(input: z.infer<typeof addLineSchema>) {
  const { name, direction } = addLineSchema.parse(input);
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("cash_flow_lines")
    .insert({ user_id: userId, name, direction });
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
}

export async function renameCashFlowLine(lineId: string, name: string) {
  const clean = z.string().trim().min(1).max(80).parse(name);
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("cash_flow_lines")
    .update({ name: clean })
    .eq("id", lineId);
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
}

export async function deleteCashFlowLine(lineId: string) {
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("cash_flow_lines")
    .delete()
    .eq("id", lineId);
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
}

// --- Investments cell -------------------------------------------------------
const setInvestmentSchema = z.object({
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  field: z.enum(["deposit", "withdrawal", "yield_amount"]),
  amount: z.number().finite(),
});

export async function setInvestmentEntry(
  input: z.infer<typeof setInvestmentSchema>,
) {
  const { year, month, field, amount } = setInvestmentSchema.parse(input);
  const { supabase, userId } = await requireUser();

  const { error } = await supabase.from("investment_entries").upsert(
    { user_id: userId, year, month, [field]: amount },
    { onConflict: "user_id,year,month" },
  );
  if (error) throw new Error(error.message);
  revalidatePath("/investments");
}

// --- Opening balance --------------------------------------------------------
export async function setOpeningBalance(
  year: number,
  field: "checking" | "invested",
  amount: number,
) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase.from("opening_balances").upsert(
    { user_id: userId, year, [field]: amount },
    { onConflict: "user_id,year" },
  );
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
  revalidatePath("/investments");
}

// --- Seed a default set of lines for a brand-new user ----------------------
// Every row carries the same keys (incl. `kind`) so the bulk upsert sends a
// uniform column set — PostgREST requires matching keys across the array.
const DEFAULT_LINES: {
  name: string;
  direction: "outflow" | "inflow";
  kind: "regular" | "card_link" | "pix_link";
  sort_order: number;
}[] = [
  { name: "Santander Card", direction: "outflow", kind: "card_link", sort_order: 0 },
  { name: "Pix", direction: "outflow", kind: "pix_link", sort_order: 100 },
  { name: "Nu Card", direction: "outflow", kind: "regular", sort_order: 1 },
  { name: "Rent", direction: "outflow", kind: "regular", sort_order: 2 },
  { name: "Power", direction: "outflow", kind: "regular", sort_order: 3 },
  { name: "Internet", direction: "outflow", kind: "regular", sort_order: 4 },
  { name: "Phone", direction: "outflow", kind: "regular", sort_order: 5 },
  { name: "Cleaning", direction: "outflow", kind: "regular", sort_order: 6 },
  { name: "Withdrawals", direction: "outflow", kind: "regular", sort_order: 7 },
  { name: "Investment", direction: "outflow", kind: "regular", sort_order: 8 },
  { name: "Salary (CLT)", direction: "inflow", kind: "regular", sort_order: 0 },
  { name: "PJ Income", direction: "inflow", kind: "regular", sort_order: 1 },
  { name: "Account Yield", direction: "inflow", kind: "regular", sort_order: 2 },
  { name: "Other", direction: "inflow", kind: "regular", sort_order: 3 },
];

export async function seedDefaultLines() {
  const { supabase, userId } = await requireUser();
  const rows = DEFAULT_LINES.map((l) => ({ ...l, user_id: userId }));
  const { error } = await supabase
    .from("cash_flow_lines")
    .upsert(rows, { onConflict: "user_id,name", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  revalidatePath("/cash-flow");
}
