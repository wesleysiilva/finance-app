import { createClient } from "@/lib/supabase/server";
import type { Card } from "@/lib/types";

/** All cards for the current user, oldest first (stable tab order). */
export async function listCards(): Promise<Card[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("cards")
    .select("id,name,bank,last4")
    .order("created_at", { ascending: true });
  return (data ?? []) as Card[];
}

/** A single card by id (null if it doesn't belong to the user / doesn't exist). */
export async function getCard(id: string): Promise<Card | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("cards")
    .select("id,name,bank,last4")
    .eq("id", id)
    .maybeSingle();
  return (data as Card) ?? null;
}
