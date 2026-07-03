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

// Resolve a category name to an id (creating it if new). Categories are GLOBAL
// and shared across cards and Pix — same resolver behaviour as the card page.
async function resolveCategory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  name: string | null | undefined,
): Promise<string | null> {
  const clean = (name ?? "").trim();
  if (!clean) return null;
  const existing = await supabase
    .from("categories")
    .select("id")
    .eq("name", clean)
    .maybeSingle();
  if (existing.data) return existing.data.id;
  const { data, error } = await supabase
    .from("categories")
    .insert({ user_id: userId, name: clean })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

const pixSchema = z.object({
  txDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // "YYYY-MM-DD"
  recipient: z.string().trim().max(120).nullable().optional(),
  amount: z.number().finite(),
  categoryName: z.string().nullable().optional(),
});

type PixInput = z.infer<typeof pixSchema>;

function periodOf(txDate: string) {
  return { year: Number(txDate.slice(0, 4)), month: Number(txDate.slice(5, 7)) };
}

export async function addPixEntry(input: PixInput) {
  const data = pixSchema.parse(input);
  const { supabase, userId } = await requireUser();
  const category_id = await resolveCategory(supabase, userId, data.categoryName);
  const { year, month } = periodOf(data.txDate);

  const { error } = await supabase.from("pix_entries").insert({
    user_id: userId,
    year,
    month,
    tx_date: data.txDate,
    recipient: data.recipient?.trim() || null,
    amount: data.amount,
    category_id,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/pix");
  revalidatePath("/cash-flow");
  revalidatePath("/dashboard");
}

export async function updatePixEntry(id: string, input: PixInput) {
  const data = pixSchema.parse(input);
  const { supabase, userId } = await requireUser();
  const category_id = await resolveCategory(supabase, userId, data.categoryName);
  const { year, month } = periodOf(data.txDate);

  const { error } = await supabase
    .from("pix_entries")
    .update({
      year,
      month,
      tx_date: data.txDate,
      recipient: data.recipient?.trim() || null,
      amount: data.amount,
      category_id,
    })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath("/pix");
  revalidatePath("/cash-flow");
  revalidatePath("/dashboard");
}

export async function deletePixEntry(id: string) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("pix_entries")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath("/pix");
  revalidatePath("/cash-flow");
  revalidatePath("/dashboard");
}
