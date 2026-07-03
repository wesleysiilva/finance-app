"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pencil, Trash2, Plus, Upload } from "lucide-react";
import type { CardMonth as CardMonthData } from "@/lib/card/queries";
import type { CardTransaction, CardTxType } from "@/lib/types";
import { MONTHS_LONG, formatMoney, formatMoneySigned } from "@/lib/money";
import { CategoryInput } from "@/components/CategoryInput";
import { MoneyCell } from "@/components/MoneyCell";
import {
  addCardTransaction,
  updateCardTransaction,
  deleteCardTransaction,
  deleteAllCardTransactions,
  deleteCardMonth,
} from "@/lib/card/actions";

const TYPE_LABELS: Record<CardTxType, string> = {
  one_off: "One-off",
  installment: "Installment",
  subscription: "Subscription",
  payment: "Payment",
  credit: "Credit",
};

type SortKey = "default" | "description" | "date" | "parcel" | "category" | "amount";

interface FormState {
  id: string | null;
  description: string;
  txDate: string;
  type: CardTxType;
  installmentCurrent: string;
  installmentTotal: string;
  amount: number;
  category: string;
}

const emptyForm = (): FormState => ({
  id: null,
  description: "",
  txDate: "",
  type: "one_off",
  installmentCurrent: "",
  installmentTotal: "",
  amount: 0,
  category: "",
});

export function CardMonth({ data }: { data: CardMonthData }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [form, setForm] = useState<FormState>(emptyForm());
  const [showForm, setShowForm] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // Default: installments first, by total installments (desc) then remaining
  // (desc). Column headers switch to sorting by that column.
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "default", dir: 1 });

  function toggleSort(key: SortKey) {
    setSort((s) =>
      s.key === key ? { key, dir: (s.dir === 1 ? -1 : 1) as 1 | -1 } : { key, dir: 1 },
    );
  }

  const rows = useMemo(() => {
    const remaining = (t: CardTransaction) =>
      (t.installment_total ?? 0) - (t.installment_current ?? 0);
    const indexed = [...data.transactions, ...data.projectedSubscriptions].map((t, i) => ({ t, i }));
    const d = sort.dir;
    indexed.sort((a, b) => {
      switch (sort.key) {
        case "amount":
          return (a.t.amount - b.t.amount) * d || a.i - b.i;
        case "description":
          return a.t.description.localeCompare(b.t.description) * d || a.i - b.i;
        case "category":
          return (a.t.category_name ?? "").localeCompare(b.t.category_name ?? "") * d || a.i - b.i;
        case "date":
          return String(a.t.tx_date ?? "").localeCompare(String(b.t.tx_date ?? "")) * d || a.i - b.i;
        case "parcel": {
          const ai = a.t.installment_total != null;
          const bi = b.t.installment_total != null;
          if (ai !== bi) return ai ? -1 : 1; // installments before non-installments
          if (ai && bi) {
            const byTotal = ((a.t.installment_total ?? 0) - (b.t.installment_total ?? 0)) * d;
            if (byTotal) return byTotal;
            const byRem = (remaining(a.t) - remaining(b.t)) * d;
            if (byRem) return byRem;
          }
          return a.i - b.i;
        }
        default: {
          // installments first, total desc then remaining desc
          const ai = a.t.type === "installment";
          const bi = b.t.type === "installment";
          if (ai !== bi) return ai ? -1 : 1;
          if (ai && bi) {
            const byTotal = (b.t.installment_total ?? 0) - (a.t.installment_total ?? 0);
            if (byTotal) return byTotal;
            const byRem = remaining(b.t) - remaining(a.t);
            if (byRem) return byRem;
          }
          return a.i - b.i;
        }
      }
    });
    return indexed.map((x) => x.t);
  }, [data.transactions, data.projectedSubscriptions, sort]);
  const hasProjected = data.projectedSubscriptions.length > 0;
  const catNames = data.categories.map((c) => c.name);
  const yearOptions = useMemo(() => {
    const s = new Set<number>(data.availableYears);
    s.add(data.year);
    s.add(data.year - 1);
    s.add(data.year + 1);
    return [...s].sort((a, b) => b - a);
  }, [data.availableYears, data.year]);

  const report = useMemo(() => computeReport(rows), [rows]);

  function go(delta: number) {
    const k = data.year * 12 + (data.month - 1) + delta;
    const y = Math.floor(k / 12);
    const m = (k % 12) + 1;
    router.push(`/card?year=${y}&month=${m}`);
  }

  function submit() {
    const payload = {
      year: data.year,
      month: data.month,
      description: form.description.trim(),
      txDate: form.txDate || null,
      type: form.type,
      installmentCurrent:
        form.type === "installment" ? Number(form.installmentCurrent) || 1 : null,
      installmentTotal:
        form.type === "installment" ? Number(form.installmentTotal) || 1 : null,
      amount: form.amount,
      categoryName: form.category || null,
    };
    if (!payload.description) return;
    startTransition(async () => {
      if (form.id) await updateCardTransaction(form.id, payload);
      else await addCardTransaction(payload);
      setForm(emptyForm());
      setShowForm(false);
      router.refresh();
    });
  }

  function startEdit(t: CardTransaction) {
    setForm({
      id: t.id,
      description: t.description,
      txDate: t.tx_date ?? "",
      type: t.type,
      installmentCurrent: t.installment_current?.toString() ?? "",
      installmentTotal: t.installment_total?.toString() ?? "",
      amount: t.amount,
      category: t.category_name ?? "",
    });
    setShowForm(true);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Card</h1>
        <div className="flex items-center gap-3">
          {confirmClear ? (
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-neutral-500">Delete:</span>
              <button
                onClick={() =>
                  startTransition(async () => {
                    await deleteCardMonth(data.year, data.month);
                    setConfirmClear(false);
                    router.refresh();
                  })
                }
                disabled={isPending}
                className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-60"
              >
                {MONTHS_LONG[data.month - 1]} {data.year} only
              </button>
              <button
                onClick={() =>
                  startTransition(async () => {
                    await deleteAllCardTransactions();
                    setConfirmClear(false);
                    router.refresh();
                  })
                }
                disabled={isPending}
                className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-60"
              >
                All history
              </button>
              <button
                onClick={() => setConfirmClear(false)}
                className="rounded-lg px-2 py-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmClear(true)}
              className="rounded-lg px-2 py-1.5 text-sm text-neutral-400 hover:text-red-600"
              title="Delete card transactions"
            >
              Reset
            </button>
          )}
          <Link
            href="/card/import"
            className="flex items-center gap-1.5 rounded-lg border border-black/10 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-white/15 dark:hover:bg-neutral-800"
          >
            <Upload size={15} /> Import PDF
          </Link>
          <div className="flex items-center gap-1">
            <button onClick={() => go(-1)} className="rounded-md p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              <ChevronLeft size={18} />
            </button>
            <select
              value={data.month}
              onChange={(e) => router.push(`/card?year=${data.year}&month=${e.target.value}`)}
              className="rounded-lg border border-black/10 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
            >
              {MONTHS_LONG.map((mm, i) => (
                <option key={mm} value={i + 1}>{mm}</option>
              ))}
            </select>
            <select
              value={data.year}
              onChange={(e) => router.push(`/card?year=${e.target.value}&month=${data.month}`)}
              className="rounded-lg border border-black/10 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <button onClick={() => go(1)} className="rounded-md p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {hasProjected && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200">
          Future month — subscriptions (marked <em>projected</em>) are carried
          from your latest bill and update automatically when you import a new one.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        {/* Transactions */}
        <div className="overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-neutral-50 text-left text-neutral-500 dark:bg-neutral-900">
                <Th label="Description" col="description" sort={sort} onSort={toggleSort} />
                <Th label="Date" col="date" sort={sort} onSort={toggleSort} />
                <Th label="Parcel" col="parcel" sort={sort} onSort={toggleSort} />
                <Th label="Category" col="category" sort={sort} onSort={toggleSort} />
                <Th label="Amount" col="amount" sort={sort} onSort={toggleSort} align="right" />
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-sm text-neutral-500">
                    No transactions this month. Add one below.
                  </td>
                </tr>
              )}
              {rows.map((t) => (
                <tr key={t.id} className={`border-t border-black/5 dark:border-white/5 ${t.projected ? "text-neutral-400" : ""}`}>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-2 font-medium">
                      {t.description}
                      {t.projected && (
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-blue-700 dark:bg-blue-900 dark:text-blue-200">
                          projected
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-neutral-400">{TYPE_LABELS[t.type]}</div>
                  </td>
                  <td className="px-2 py-1.5 text-neutral-500">{t.tx_date ?? "—"}</td>
                  <td className="px-2 py-1.5 tabular-nums text-neutral-500">
                    {t.installment_total ? `${t.installment_current}/${t.installment_total}` : "—"}
                  </td>
                  <td className="px-2 py-1.5">{t.category_name ?? "—"}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatMoney(t.amount)}</td>
                  <td className="px-2 py-1.5">
                    {!t.projected && (
                      <div className="flex justify-end gap-1">
                        <button onClick={() => startEdit(t)} className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800">
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => startTransition(async () => { await deleteCardTransaction(t.id); router.refresh(); })}
                          className="rounded p-1 text-neutral-300 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-black/10 bg-neutral-50 font-semibold dark:border-white/10 dark:bg-neutral-900">
                <td className="px-3 py-2" colSpan={4}>Month total</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatMoney(report.total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Reporting */}
        <div className="space-y-4">
          {data.statementTotal != null && (
            <Reconciliation appTotal={report.total} billTotal={data.statementTotal} />
          )}
          <ReportCard
            title="By category"
            rows={report.byCategory.map((c) => [c.name, formatMoney(c.sum)])}
            total={formatMoney(report.total)}
          />
          <ReportCard
            title="Installments starting"
            rows={report.starting.map((t) => [t.description, formatMoney(t.amount)])}
            total={formatMoney(report.starting.reduce((a, t) => a + t.amount, 0))}
            empty="None starting this month"
          />
          <ReportCard
            title="Installments ending"
            rows={report.ending.map((t) => [t.description, formatMoney(t.amount)])}
            total={formatMoney(report.ending.reduce((a, t) => a + t.amount, 0))}
            empty="None ending this month"
          />
          <ReportCard
            title="Continuing (left)"
            rows={report.continuing.map((t) => [t.description, `${t.remaining} left`])}
            total={formatMoney(report.continuing.reduce((a, t) => a + t.amount, 0))}
            empty="No open installments"
          />
        </div>
      </div>

      {/* Add / edit */}
      {!showForm && (
        <button
          onClick={() => { setForm(emptyForm()); setShowForm(true); }}
          className="flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900"
        >
          <Plus size={16} /> Add transaction
        </button>
      )}

      {showForm && (
        <div className="rounded-xl border border-black/10 p-4 dark:border-white/10">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-neutral-500">
              Description
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-800"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-neutral-500">
              Date
              <input
                type="date"
                value={form.txDate}
                onChange={(e) => setForm({ ...form, txDate: e.target.value })}
                className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-800"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-neutral-500">
              Type
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as CardTxType })}
                className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-800"
              >
                {Object.entries(TYPE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </label>

            {form.type === "installment" && (
              <div className="flex items-end gap-2">
                <label className="flex flex-col gap-1 text-xs text-neutral-500">
                  Current
                  <input
                    type="number" min={1} max={99} maxLength={2}
                    value={form.installmentCurrent}
                    onChange={(e) => setForm({ ...form, installmentCurrent: e.target.value })}
                    className="w-14 rounded-lg border border-black/10 bg-white px-2 py-1.5 text-center text-sm tabular-nums dark:border-white/15 dark:bg-neutral-800"
                  />
                </label>
                <span className="pb-2 text-neutral-400">/</span>
                <label className="flex flex-col gap-1 text-xs text-neutral-500">
                  Total
                  <input
                    type="number" min={1} max={99} maxLength={2}
                    value={form.installmentTotal}
                    onChange={(e) => setForm({ ...form, installmentTotal: e.target.value })}
                    className="w-14 rounded-lg border border-black/10 bg-white px-2 py-1.5 text-center text-sm tabular-nums dark:border-white/15 dark:bg-neutral-800"
                  />
                </label>
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs text-neutral-500">
              Category
              <CategoryInput
                value={form.category}
                options={catNames}
                onChange={(v) => setForm({ ...form, category: v })}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-neutral-500">
              Amount
              <div className="rounded-lg border border-black/10 dark:border-white/15">
                <MoneyCell value={form.amount} onCommit={(v) => setForm({ ...form, amount: v })} align="left" />
              </div>
            </label>
          </div>

          <div className="mt-4 flex gap-2">
            <button
              onClick={submit}
              disabled={isPending}
              className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60 dark:bg-white dark:text-neutral-900"
            >
              {form.id ? "Save changes" : "Add transaction"}
            </button>
            <button
              onClick={() => { setForm(emptyForm()); setShowForm(false); }}
              className="rounded-lg px-4 py-2 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Th({
  label,
  col,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; dir: 1 | -1 };
  onSort: (col: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === col;
  return (
    <th className={`px-2 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        onClick={() => onSort(col)}
        className={`inline-flex items-center gap-1 hover:text-neutral-800 dark:hover:text-neutral-200 ${
          active ? "text-neutral-800 dark:text-neutral-200" : ""
        }`}
      >
        {label}
        <span className="text-[10px] text-neutral-400">
          {active ? (sort.dir === 1 ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

function ReportCard({
  title,
  rows,
  total,
  empty,
}: {
  title: string;
  rows: [string, string][];
  total?: string;
  empty?: string;
}) {
  return (
    <div className="rounded-xl border border-black/10 p-3 dark:border-white/10">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-neutral-400">{empty ?? "—"}</p>
      ) : (
        <>
          <ul className="space-y-1 text-sm">
            {rows.map(([k, v], i) => (
              <li key={i} className="flex items-baseline justify-between gap-2">
                <span className="truncate text-neutral-600 dark:text-neutral-300">{k}</span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-neutral-500">{v}</span>
              </li>
            ))}
          </ul>
          {total != null && rows.length > 1 && (
            <div className="mt-2 flex justify-between gap-2 border-t border-black/10 pt-1.5 text-sm font-medium dark:border-white/10">
              <span className="text-neutral-500">Total</span>
              <span className="shrink-0 whitespace-nowrap tabular-nums">{total}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Reconciliation({ appTotal, billTotal }: { appTotal: number; billTotal: number }) {
  const diff = appTotal - billTotal;
  const ok = Math.abs(diff) < 1; // ignore sub-real rounding / prior-balance carryover
  return (
    <div className="rounded-xl border border-black/10 p-3 dark:border-white/10">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Reconciliation
      </h3>
      <div className="space-y-1 text-sm">
        <div className="flex justify-between gap-2">
          <span className="text-neutral-500">App total</span>
          <span className="tabular-nums">{formatMoney(appTotal)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-neutral-500">Bill total</span>
          <span className="tabular-nums">{formatMoney(billTotal)}</span>
        </div>
        <div className={`flex justify-between gap-2 border-t border-black/10 pt-1.5 font-medium dark:border-white/10 ${ok ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}`}>
          <span>{ok ? "Match" : "Difference"}</span>
          <span className="tabular-nums">{ok ? "✓" : formatMoneySigned(diff)}</span>
        </div>
      </div>
    </div>
  );
}

function computeReport(rows: CardTransaction[]) {
  let total = 0;
  const cat = new Map<string, number>();
  const ending: CardTransaction[] = [];
  const starting: CardTransaction[] = [];
  const continuing: (CardTransaction & { remaining: number })[] = [];

  for (const t of rows) {
    total += t.amount;
    const name = t.category_name ?? "Uncategorized";
    cat.set(name, (cat.get(name) ?? 0) + t.amount);
    if (t.type === "installment" && t.installment_current != null && t.installment_total != null) {
      if (t.installment_current === 1) starting.push(t);
      if (t.installment_current >= t.installment_total) ending.push(t);
      else continuing.push({ ...t, remaining: t.installment_total - t.installment_current });
    }
  }

  const byCategory = [...cat.entries()]
    .map(([name, sum]) => ({ name, sum }))
    .sort((a, b) => b.sum - a.sum);

  return { total, byCategory, ending, starting, continuing };
}
