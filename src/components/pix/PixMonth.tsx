"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Pencil, Trash2, Plus } from "lucide-react";
import type { PixMonth as PixMonthData } from "@/lib/pix/queries";
import type { PixEntry } from "@/lib/types";
import { MONTHS_LONG, formatMoney } from "@/lib/money";
import { CategoryInput } from "@/components/CategoryInput";
import { MoneyCell } from "@/components/MoneyCell";
import { addPixEntry, updatePixEntry, deletePixEntry } from "@/lib/pix/actions";

interface FormState {
  id: string | null;
  txDate: string;
  recipient: string;
  amount: number;
  category: string;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const emptyForm = (): FormState => ({
  id: null,
  txDate: todayISO(),
  recipient: "",
  amount: 0,
  category: "",
});

// "YYYY-MM-DD" → "DD/MM"
const shortDate = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");

export function PixMonth({ data }: { data: PixMonthData }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState<FormState>(emptyForm());
  const [showForm, setShowForm] = useState(false);

  const catNames = data.categories.map((c) => c.name);
  const yearOptions = useMemo(() => {
    const s = new Set<number>(data.availableYears);
    s.add(data.year);
    s.add(data.year - 1);
    s.add(data.year + 1);
    return [...s].sort((a, b) => b - a);
  }, [data.availableYears, data.year]);

  const total = useMemo(
    () => data.entries.reduce((a, e) => a + e.amount, 0),
    [data.entries],
  );

  function go(delta: number) {
    const k = data.year * 12 + (data.month - 1) + delta;
    router.push(`/pix?year=${Math.floor(k / 12)}&month=${(k % 12) + 1}`);
  }

  function submit() {
    const payload = {
      txDate: form.txDate,
      recipient: form.recipient.trim() || null,
      amount: form.amount,
      categoryName: form.category || null,
    };
    if (!payload.txDate) return;
    startTransition(async () => {
      if (form.id) await updatePixEntry(form.id, payload);
      else await addPixEntry(payload);
      setForm(emptyForm());
      setShowForm(false);
      router.refresh();
    });
  }

  function startEdit(e: PixEntry) {
    setForm({
      id: e.id,
      txDate: e.tx_date,
      recipient: e.recipient ?? "",
      amount: e.amount,
      category: e.category_name ?? "",
    });
    setShowForm(true);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Pix</h1>
        <div className="flex items-center gap-1">
          <button onClick={() => go(-1)} className="rounded-md p-1.5 hover:bg-surface-hover">
            <ChevronLeft size={18} />
          </button>
          <select
            value={data.month}
            onChange={(e) => router.push(`/pix?year=${data.year}&month=${e.target.value}`)}
            className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm  "
          >
            {MONTHS_LONG.map((mm, i) => (
              <option key={mm} value={i + 1}>{mm}</option>
            ))}
          </select>
          <select
            value={data.year}
            onChange={(e) => router.push(`/pix?year=${e.target.value}&month=${data.month}`)}
            className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm  "
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button onClick={() => go(1)} className="rounded-md p-1.5 hover:bg-surface-hover">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-elevated text-left text-muted ">
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-2 py-2 font-medium">Recipient</th>
              <th className="px-2 py-2 font-medium">Category</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {data.entries.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-sm text-muted">
                  No Pix this month. Add one below.
                </td>
              </tr>
            )}
            {data.entries.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-3 py-1.5 tabular-nums text-muted">{shortDate(e.tx_date)}</td>
                <td className="px-2 py-1.5">{e.recipient ?? "—"}</td>
                <td className="px-2 py-1.5">{e.category_name ?? "—"}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(e.amount)}</td>
                <td className="px-2 py-1.5">
                  <div className="flex justify-end gap-1">
                    <button onClick={() => startEdit(e)} className="rounded p-1 text-faint hover:bg-surface-hover hover:text-ink ">
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => startTransition(async () => { await deletePixEntry(e.id); router.refresh(); })}
                      className="rounded p-1 text-faint hover:bg-surface-hover hover:text-neg "
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line bg-elevated font-semibold  ">
              <td className="px-3 py-2" colSpan={3}>Month total</td>
              <td className="px-2 py-2 text-right tabular-nums">{formatMoney(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {!showForm && (
        <button
          onClick={() => { setForm(emptyForm()); setShowForm(true); }}
          className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover  "
        >
          <Plus size={16} /> Add Pix
        </button>
      )}

      {showForm && (
        <div className="rounded-xl border border-line p-4 ">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Date
              <input
                type="date"
                value={form.txDate}
                onChange={(e) => setForm({ ...form, txDate: e.target.value })}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm  "
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Recipient
              <input
                value={form.recipient}
                onChange={(e) => setForm({ ...form, recipient: e.target.value })}
                placeholder="Optional"
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm  "
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Category
              <CategoryInput
                value={form.category}
                options={catNames}
                onChange={(v) => setForm({ ...form, category: v })}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Amount
              <div className="rounded-lg border border-line">
                <MoneyCell value={form.amount} onCommit={(v) => setForm({ ...form, amount: v })} align="left" />
              </div>
            </label>
          </div>

          <div className="mt-4 flex gap-2">
            <button
              onClick={submit}
              disabled={isPending}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60  "
            >
              {form.id ? "Save changes" : "Add Pix"}
            </button>
            <button
              onClick={() => { setForm(emptyForm()); setShowForm(false); }}
              className="rounded-lg px-4 py-2 text-sm text-muted hover:bg-surface-hover"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
