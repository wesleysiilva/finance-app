"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { projectMonth } from "@/lib/card/queries";
import { normDesc, sameMerchant } from "@/lib/card/merchant";
import { DEFAULT_BANK, getParser } from "@/lib/card/parsers";
import { fetchAll } from "@/lib/supabase/paginate";
import type { CardTransaction } from "@/lib/types";

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return { supabase, userId: user.id };
}

// Resolve a category name to an id (creating it if new), scoped to this user.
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

// Persist "this merchant → this category" so future imports auto-fill it, even
// after a card-data reset. Best-effort: silently no-ops if the merchant_rules
// migration (0004) hasn't been applied yet.
async function recordMerchantRule(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  description: string,
  categoryId: string | null,
): Promise<void> {
  if (!categoryId) return;
  const pattern = normDesc(description);
  if (!pattern) return;
  try {
    await supabase
      .from("merchant_rules")
      .upsert(
        { user_id: userId, pattern, category_id: categoryId },
        { onConflict: "user_id,pattern" },
      );
  } catch {
    // merchant_rules table not present yet — ignore.
  }
}

// --- Cards CRUD ------------------------------------------------------------
// A card owns its transactions/statements/summaries and one cash-flow outflow
// line (kind 'card_link') whose amounts auto-fill from the card's monthly total.

const cardSchema = z.object({
  name: z.string().trim().min(1).max(60),
  bank: z.string().trim().min(1).max(40).optional(),
  last4: z.string().trim().regex(/^\d{4}$/).nullable().optional(),
});

export async function createCard(input: z.infer<typeof cardSchema>) {
  const data = cardSchema.parse(input);
  const { supabase, userId } = await requireUser();
  // Keep bank to a registered parser so imports have something to route to.
  const bank = data.bank && getParser(data.bank).bank === data.bank ? data.bank : DEFAULT_BANK;

  const { data: card, error } = await supabase
    .from("cards")
    .insert({ user_id: userId, name: data.name, bank, last4: data.last4 ?? null })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  // Give the card its cash-flow line (outflow, auto-filled). Placed after any
  // existing outflow lines.
  const { data: last } = await supabase
    .from("cash_flow_lines")
    .select("sort_order")
    .eq("user_id", userId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const sort_order = (last?.sort_order ?? 0) + 1;
  await supabase.from("cash_flow_lines").insert({
    user_id: userId,
    name: data.name,
    direction: "outflow",
    kind: "card_link",
    card_id: card.id,
    sort_order,
  });

  revalidatePath("/card");
  revalidatePath("/cash-flow");
  return { id: card.id as string };
}

export async function renameCard(id: string, name: string) {
  const clean = name.trim();
  if (!clean) throw new Error("Name required");
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("cards")
    .update({ name: clean })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  // Keep the linked cash-flow line label in sync.
  await supabase
    .from("cash_flow_lines")
    .update({ name: clean })
    .eq("user_id", userId)
    .eq("card_id", id)
    .eq("kind", "card_link");
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

// Delete a card and everything it owns. FK ON DELETE CASCADE removes its
// transactions, statements, summaries and its cash-flow line.
export async function deleteCard(id: string) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("cards")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

const txSchema = z.object({
  cardId: z.string().uuid(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  description: z.string().trim().min(1).max(120),
  txDate: z.string().nullable().optional(),
  type: z.enum(["one_off", "installment", "subscription", "payment", "credit"]),
  installmentCurrent: z.number().int().min(1).nullable().optional(),
  installmentTotal: z.number().int().min(1).nullable().optional(),
  amount: z.number().finite(),
  categoryName: z.string().nullable().optional(),
});

type TxInput = z.infer<typeof txSchema>;

function installmentFields(input: TxInput) {
  if (input.type === "installment") {
    return {
      installment_current: input.installmentCurrent ?? 1,
      installment_total: input.installmentTotal ?? 1,
    };
  }
  return { installment_current: null, installment_total: null };
}

export async function addCardTransaction(input: TxInput) {
  const data = txSchema.parse(input);
  const { supabase, userId } = await requireUser();
  const category_id = await resolveCategory(supabase, userId, data.categoryName);

  const { error } = await supabase.from("card_transactions").insert({
    user_id: userId,
    card_id: data.cardId,
    year: data.year,
    month: data.month,
    description: data.description,
    tx_date: data.txDate || null,
    amount: data.amount,
    category_id,
    type: data.type,
    ...installmentFields(data),
  });
  if (error) throw new Error(error.message);
  await recordMerchantRule(supabase, userId, data.description, category_id);
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

export async function updateCardTransaction(id: string, input: TxInput) {
  const data = txSchema.parse(input);
  const { supabase, userId } = await requireUser();
  const category_id = await resolveCategory(supabase, userId, data.categoryName);

  const { error } = await supabase
    .from("card_transactions")
    .update({
      year: data.year,
      month: data.month,
      description: data.description,
      tx_date: data.txDate || null,
      amount: data.amount,
      category_id,
      type: data.type,
      ...installmentFields(data),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  await recordMerchantRule(supabase, userId, data.description, category_id);
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

export async function deleteCardTransaction(id: string) {
  const { supabase } = await requireUser();
  const { error } = await supabase.from("card_transactions").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

// Delete every transaction for ONE card (recovery/reset before re-importing).
export async function deleteAllCardTransactions(cardId: string) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("card_transactions")
    .delete()
    .eq("user_id", userId)
    .eq("card_id", cardId);
  if (error) throw new Error(error.message);
  try {
    await supabase
      .from("card_statements")
      .delete()
      .eq("user_id", userId)
      .eq("card_id", cardId);
  } catch {
    // card_statements table may not exist yet — ignore.
  }
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

// Delete only one card's transactions filed under a statement month (and its
// stored bill total). Materialized installments in OTHER months are kept.
export async function deleteCardMonth(cardId: string, year: number, month: number) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase
    .from("card_transactions")
    .delete()
    .eq("user_id", userId)
    .eq("card_id", cardId)
    .eq("year", year)
    .eq("month", month);
  if (error) throw new Error(error.message);
  try {
    await supabase
      .from("card_statements")
      .delete()
      .eq("user_id", userId)
      .eq("card_id", cardId)
      .eq("year", year)
      .eq("month", month);
  } catch {
    // card_statements table may not exist yet — ignore.
  }
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}

// --- Bulk import from a parsed PDF bill ------------------------------------
const importRowSchema = z.object({
  description: z.string().trim().min(1).max(160),
  date: z.string().nullable().optional(), // "DD/MM"
  type: z.enum(["one_off", "installment", "subscription", "payment", "credit"]),
  installmentCurrent: z.number().int().nullable().optional(),
  installmentTotal: z.number().int().nullable().optional(),
  amount: z.number().finite(),
  categoryName: z.string().nullable().optional(),
});

const importSchema = z.object({
  cardId: z.string().uuid(),
  // Bank the bill was parsed as (auto-detected from its content). If it differs
  // from the card's stored bank, the card is corrected to match.
  bank: z.string().trim().min(1).max(40).optional(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  statementTotal: z.number().finite().nullable().optional(),
  createAdjustment: z.boolean().optional(),
  rows: z.array(importRowSchema).min(1).max(1000),
});

// "DD/MM" + statement period → best-effort ISO date (purchase is on/before the
// statement month, so a later month means the previous year).
function isoDate(ddmm: string | null | undefined, year: number, month: number): string | null {
  if (!ddmm) return null;
  const m = ddmm.match(/^(\d{2})\/(\d{2})$/);
  if (!m) return null;
  const dd = m[1];
  const mm = Number(m[2]);
  const y = mm > month ? year - 1 : year;
  return `${y}-${m[2]}-${dd}`;
}

const mmdd = (iso: string | null): string => (iso ? iso.slice(5) : "");
const addMonths = (y: number, m: number, off: number) => {
  const k = y * 12 + (m - 1) + off;
  return { year: Math.floor(k / 12), month: (k % 12) + 1 };
};
// Series identity for an installment occurrence in a given period. Matches on
// description + purchase date (MM-DD) + total installments + period — NOT the
// amount (installments vary by cents). Used to avoid re-importing already
// materialized installments next month.
const instKey = (desc: string, iso: string | null, total: number | null, y: number, m: number) =>
  `i|${normDesc(desc)}|${mmdd(iso)}|${total}|${y}-${m}`;
const singleKey = (type: string, desc: string, iso: string | null, amount: number, y: number, m: number) =>
  `s|${type}|${normDesc(desc)}|${mmdd(iso)}|${amount}|${y}-${m}`;

interface ExistingRow {
  description: string;
  tx_date: string | null;
  installment_total: number | null;
  amount: number;
  type: string;
  year: number;
  month: number;
}

export async function importCardTransactions(input: z.infer<typeof importSchema>) {
  const { cardId, bank, year, month, statementTotal, createAdjustment, rows } = importSchema.parse(input);
  const { supabase, userId } = await requireUser();

  // Correct the card's stored bank to what the bill was actually parsed as, so
  // the detected-bank matches the card going forward (only for a known parser).
  if (bank && getParser(bank).bank === bank) {
    await supabase
      .from("cards")
      .update({ bank })
      .eq("id", cardId)
      .eq("user_id", userId)
      .neq("bank", bank);
  }

  // Persist the bill's own total for later reconciliation (best-effort).
  if (statementTotal != null) {
    try {
      await supabase.from("card_statements").upsert(
        { user_id: userId, card_id: cardId, year, month, statement_total: statementTotal },
        { onConflict: "user_id,card_id,year,month" },
      );
    } catch {
      // card_statements table not present yet — ignore.
    }
  }

  // Resolve distinct category names to ids up front.
  const names = [...new Set(rows.map((r) => (r.categoryName ?? "").trim()).filter(Boolean))];
  const nameToId = new Map<string, string>();
  for (const name of names) {
    const id = await resolveCategory(supabase, userId, name);
    if (id) nameToId.set(name, id);
  }

  // Learn merchant → category from this import (one rule per description).
  const ruleByDesc = new Map<string, string>();
  for (const r of rows) {
    const cid = r.categoryName ? nameToId.get(r.categoryName.trim()) : undefined;
    if (cid) ruleByDesc.set(r.description, cid);
  }
  for (const [desc, cid] of ruleByDesc) {
    await recordMerchantRule(supabase, userId, desc, cid);
  }

  // Build a set of already-stored keys so re-imports don't duplicate. Scoped to
  // THIS card — the same merchant on another card is a separate charge.
  const existing = await fetchAll<ExistingRow>((from, to) =>
    supabase
      .from("card_transactions")
      .select("description,tx_date,installment_total,amount,type,year,month")
      .eq("card_id", cardId)
      .range(from, to),
  );
  // Keys ALREADY in the database. Dedup is only against these (cross-import,
  // so re-importing next month doesn't duplicate) — NOT against other rows in
  // this same bill, since two distinct purchases from the same merchant on the
  // same day with the same installment count are legitimately separate charges.
  const existingKeys = new Set<string>();
  for (const e of (existing ?? []) as ExistingRow[]) {
    if (e.type === "installment") {
      existingKeys.add(instKey(e.description, e.tx_date, e.installment_total, e.year, e.month));
    } else {
      existingKeys.add(singleKey(e.type, e.description, e.tx_date, Number(e.amount), e.year, e.month));
    }
  }

  type Payload = {
    user_id: string; card_id: string; year: number; month: number; description: string;
    tx_date: string | null; installment_current: number | null;
    installment_total: number | null; amount: number; category_id: string | null;
    cardholder_id: null; type: string;
  };
  const payload: Payload[] = [];
  const push = (p: Omit<Payload, "user_id" | "card_id" | "cardholder_id">) =>
    payload.push({ ...p, user_id: userId, card_id: cardId, cardholder_id: null });

  // Part 1: insert every bill line in the statement month (as charged). Track,
  // per installment series, the HIGHEST installment number the bill lists — a
  // bill may list a whole anticipated schedule (02/10…10/10) in one statement.
  type Series = {
    maxCur: number; total: number; tx: string | null;
    description: string; amount: number; category_id: string | null;
  };
  const series = new Map<string, Series>();

  for (const r of rows) {
    const tx = isoDate(r.date, year, month);
    const category_id = r.categoryName ? nameToId.get(r.categoryName.trim()) ?? null : null;

    if (r.type === "installment" && r.installmentCurrent != null && r.installmentTotal != null) {
      const total = r.installmentTotal;
      const key = instKey(r.description, tx, total, year, month);
      if (!existingKeys.has(key)) {
        push({
          year, month, description: r.description, tx_date: tx,
          installment_current: r.installmentCurrent, installment_total: total,
          amount: r.amount, category_id, type: "installment",
        });
      }
      // Include amount so two distinct purchases from the same merchant, same
      // day and same installment count (different values) are separate series
      // and each is rolled forward. Within a series (anticipated/cancelled
      // schedule) the lines share the amount, so they still merge.
      const sk = `${normDesc(r.description)}|${mmdd(tx)}|${total}|${r.amount}`;
      const prev = series.get(sk);
      if (!prev || r.installmentCurrent > prev.maxCur) {
        series.set(sk, {
          maxCur: r.installmentCurrent, total, tx,
          description: r.description, amount: r.amount, category_id,
        });
      }
    } else {
      const key = singleKey(r.type, r.description, tx, r.amount, year, month);
      if (existingKeys.has(key)) continue;
      push({
        year, month, description: r.description, tx_date: tx,
        installment_current: null, installment_total: null,
        amount: r.amount, category_id, type: r.type,
      });
    }
  }

  // Part 2: roll each series forward, one occurrence per following month, from
  // the highest listed installment up to the total.
  for (const s of series.values()) {
    for (let cur = s.maxCur + 1; cur <= s.total; cur++) {
      const { year: yk, month: mk } = addMonths(year, month, cur - s.maxCur);
      const key = instKey(s.description, s.tx, s.total, yk, mk);
      if (existingKeys.has(key)) continue;
      push({
        year: yk, month: mk, description: s.description, tx_date: s.tx,
        installment_current: cur, installment_total: s.total,
        amount: s.amount, category_id: s.category_id, type: "installment",
      });
    }
  }

  // Optional adjustment: make the statement month's total match the bill total
  // exactly (bill is the source of truth). Computed against what the month will
  // actually hold: rows already in the DB (minus any prior adjustment) + the
  // new statement-month inserts.
  if (createAdjustment && statementTotal != null) {
    const existMonthSum = ((existing ?? []) as ExistingRow[])
      .filter((e) => e.year === year && e.month === month && e.description !== "Adjustment")
      .reduce((a, e) => a + Number(e.amount), 0);
    const newMonthSum = payload
      .filter((p) => p.year === year && p.month === month)
      .reduce((a, p) => a + p.amount, 0);
    const adjustment = Math.round((statementTotal - (existMonthSum + newMonthSum)) * 100) / 100;

    // Drop any previous adjustment for this month so they don't stack.
    await supabase
      .from("card_transactions")
      .delete()
      .eq("user_id", userId)
      .eq("card_id", cardId)
      .eq("year", year)
      .eq("month", month)
      .eq("description", "Adjustment");

    if (Math.abs(adjustment) >= 0.01) {
      const adjCat = await resolveCategory(supabase, userId, "Adjustment");
      push({
        year, month, description: "Adjustment", tx_date: null,
        installment_current: null, installment_total: null,
        amount: adjustment, category_id: adjCat, type: "one_off",
      });
    }
  }

  if (payload.length > 0) {
    const { error } = await supabase.from("card_transactions").insert(payload);
    if (error) throw new Error(error.message);
  }
  revalidatePath("/card");
  revalidatePath("/cash-flow");
  return { inserted: payload.length };
}

// Suggest a category for each description from how the user categorized the
// same merchant before. Uses an exact match on the normalized description
// first, then falls back to brand matching (so a NEW variant like
// MERCADOLIVRE*5PRODUTOS inherits the category of MERCADOLIVRE*MERCADOL).
// Votes are weighted by how often each category was used for that merchant.
export async function getCategorySuggestions(
  descriptions: string[],
): Promise<Record<string, string>> {
  const { supabase } = await requireUser();
  const catName = (c: { name: string } | { name: string }[] | null) =>
    (Array.isArray(c) ? c[0]?.name : c?.name) ?? null;

  // votesByKey[normDesc] = { categoryName -> weight }
  const votesByKey = new Map<string, Map<string, number>>();
  const vote = (desc: string, name: string, weight: number) => {
    const key = normDesc(desc);
    if (!key) return;
    const m = votesByKey.get(key) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + weight);
    votesByKey.set(key, m);
  };

  // Persistent learned rules (survive card-data resets).
  try {
    const { data } = await supabase
      .from("merchant_rules")
      .select("pattern,categories(name)");
    for (const row of (data ?? []) as unknown as {
      pattern: string;
      categories: { name: string } | { name: string }[] | null;
    }[]) {
      const name = catName(row.categories);
      if (name) vote(row.pattern, name, 2); // explicit rules weigh a bit more
    }
  } catch {
    // merchant_rules not present yet — fall back to transactions below.
  }

  // Also learn from every categorized transaction (frequency signal).
  const txData = await fetchAll<unknown>((from, to) =>
    supabase
      .from("card_transactions")
      .select("description,categories(name)")
      .not("category_id", "is", null)
      .range(from, to) as unknown as PromiseLike<{ data: unknown[] | null; error: unknown }>,
  );
  for (const row of txData as unknown as {
    description: string;
    categories: { name: string } | { name: string }[] | null;
  }[]) {
    const name = catName(row.categories);
    if (name) vote(row.description, name, 1);
  }

  const argmax = (m: Map<string, number>): string | null => {
    let best: string | null = null;
    let bestN = 0;
    for (const [n, c] of m) if (c > bestN) { bestN = c; best = n; }
    return best;
  };

  const out: Record<string, string> = {};
  for (const d of descriptions) {
    const key = normDesc(d);
    // 1) exact match on the normalized description
    const exact = votesByKey.get(key);
    if (exact) {
      const n = argmax(exact);
      if (n) out[key] = n;
      continue;
    }
    // 2) brand match: merge votes from every same-merchant key
    const merged = new Map<string, number>();
    for (const [k, votes] of votesByKey) {
      if (sameMerchant(key, k)) {
        for (const [n, c] of votes) merged.set(n, (merged.get(n) ?? 0) + c);
      }
    }
    const n = argmax(merged);
    if (n) out[key] = n;
  }
  return out;
}

// Turn the projected month into real transactions (installments rolled forward,
// subscriptions repeated) so the user can edit/import on top of it.
export async function materializeProjection(cardId: string, year: number, month: number) {
  const { supabase, userId } = await requireUser();

  const { data } = await supabase
    .from("card_transactions")
    .select(
      "id,year,month,description,tx_date,installment_current,installment_total,amount,category_id,cardholder_id,type",
    )
    .eq("card_id", cardId);

  const all: CardTransaction[] = (data ?? []).map((r) => ({
    id: r.id,
    year: r.year,
    month: r.month,
    description: r.description,
    tx_date: r.tx_date,
    installment_current: r.installment_current,
    installment_total: r.installment_total,
    amount: Number(r.amount),
    category_id: r.category_id,
    category_name: null,
    cardholder_id: r.cardholder_id,
    type: r.type,
  }));

  const projected = projectMonth(all, year, month);
  if (projected.length === 0) return;

  const rows = projected.map((t) => ({
    user_id: userId,
    card_id: cardId,
    year,
    month,
    description: t.description,
    tx_date: t.tx_date,
    installment_current: t.installment_current,
    installment_total: t.installment_total,
    amount: t.amount,
    category_id: t.category_id,
    cardholder_id: t.cardholder_id,
    type: t.type,
  }));

  const { error } = await supabase.from("card_transactions").insert(rows);
  if (error) throw new Error(error.message);
  revalidatePath("/card");
  revalidatePath("/cash-flow");
}
