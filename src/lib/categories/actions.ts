"use server";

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

export interface Category {
  id: string;
  name: string;
  color: string | null;
}

/** Get or create a category by name; returns its id. Used by the combobox. */
export async function ensureCategory(name: string): Promise<string> {
  const clean = z.string().trim().min(1).max(60).parse(name);
  const { supabase, userId } = await requireUser();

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
