"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload, FileText, Loader2, ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { TxType } from "@/lib/card/parsers";
import { MONTHS_LONG, formatMoney, formatMoneySigned } from "@/lib/money";
import { CategoryInput } from "@/components/CategoryInput";
import { importCardTransactions, getCategorySuggestions } from "@/lib/card/actions";

import { normDesc, sameMerchant } from "@/lib/card/merchant";

const TYPES: TxType[] = ["one_off", "installment", "subscription", "payment", "credit"];
const TYPE_LABEL: Record<TxType, string> = {
  one_off: "One-off",
  installment: "Installment",
  subscription: "Subscription",
  payment: "Payment",
  credit: "Credit",
};

interface Row {
  include: boolean;
  cardholder: string;
  last4: string | null;
  date: string | null;
  description: string;
  type: TxType;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  amount: number;
  category: string;
}

export function ImportWizard({
  cardId,
  cardName,
  bank,
  categories,
  defaultYear,
  defaultMonth,
}: {
  cardId: string;
  cardName: string;
  bank: string;
  categories: string[];
  defaultYear: number;
  defaultMonth: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [statementTotal, setStatementTotal] = useState<number | null>(null);
  const [detectedBank, setDetectedBank] = useState<string>(bank);
  const [year, setYear] = useState(defaultYear);
  const [month, setMonth] = useState(defaultMonth);
  const [confirming, setConfirming] = useState(false);
  const [createAdjustment, setCreateAdjustment] = useState(true);

  async function onFile(file: File) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { extractBill } = await import("@/lib/card/pdfExtract");
      const bill = await extractBill(file, bank);
      if (bill.transactions.length === 0) {
        setError("No transactions found. Is this a bill PDF with a text layer?");
        setBusy(false);
        return;
      }
      setDetectedBank(bill.detectedBank);
      if (bill.bankMismatch) {
        setNotice(
          `This looks like a ${bill.detectedBank} bill (the card is set to “${bank}”). It was parsed with the ${bill.detectedBank} reader, and importing will set this card's bank to ${bill.detectedBank}.`,
        );
      }
      setStatementTotal(bill.statementTotal);

      // Default the target period to the bill's own statement month (detected
      // from "Esta Fatura …"), not the current calendar month.
      if (bill.statementMonth) setMonth(bill.statementMonth);
      if (bill.statementYear) setYear(bill.statementYear);

      // Learn categories: reuse the category last assigned to the same merchant.
      let suggestions: Record<string, string> = {};
      try {
        suggestions = await getCategorySuggestions(
          [...new Set(bill.transactions.map((t) => t.description))],
        );
      } catch {
        // non-fatal: fall back to empty categories
      }

      setRows(
        bill.transactions.map((t) => ({
          include: t.type !== "payment", // exclude the bill payment by default
          cardholder: t.cardholder ?? "",
          last4: t.cardholderLast4,
          date: t.date,
          description: t.description,
          type: t.type,
          installmentCurrent: t.installmentCurrent,
          installmentTotal: t.installmentTotal,
          amount: t.amount,
          category: suggestions[normDesc(t.description)] ?? "",
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to read the PDF.");
    } finally {
      setBusy(false);
    }
  }

  function update(i: number, patch: Partial<Row>) {
    setRows((prev) => prev && prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  // When a row's category is committed, copy it to every other row of the same
  // merchant that is still uncategorized (never overwrites a manual choice).
  function applyToSimilar(i: number, category: string) {
    const cat = category.trim();
    setRows((prev) => {
      if (!prev) return prev;
      if (!cat) {
        return prev.map((r, idx) => (idx === i ? { ...r, category: cat } : r));
      }
      const source = prev[i].description;
      return prev.map((r, idx) => {
        if (idx === i) return { ...r, category: cat };
        if (!r.category.trim() && sameMerchant(source, r.description)) {
          return { ...r, category: cat };
        }
        return r;
      });
    });
  }

  const included = rows?.filter((r) => r.include) ?? [];
  const includedSum = included.reduce((a, r) => a + r.amount, 0);
  const uncategorizedCount = included.filter((r) => !r.category.trim()).length;

  // Autocomplete options: saved categories + any typed on rows in this import,
  // so a new category typed on one row is immediately suggested on the rest.
  const categoryOptions = useMemo(() => {
    const set = new Set(categories);
    for (const r of rows ?? []) {
      const v = r.category.trim();
      if (v) set.add(v);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [categories, rows]);

  function commit() {
    if (!rows) return;
    setConfirming(false);
    const payload = {
      cardId,
      bank: detectedBank,
      year,
      month,
      statementTotal,
      createAdjustment: createAdjustment && statementTotal != null,
      rows: included.map((r) => ({
        description: r.description,
        date: r.date,
        type: r.type,
        installmentCurrent: r.installmentCurrent,
        installmentTotal: r.installmentTotal,
        amount: r.amount,
        categoryName: r.category || null,
      })),
    };
    startTransition(async () => {
      try {
        await importCardTransactions(payload);
        router.push(`/card?card=${cardId}&year=${year}&month=${month}`);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Import failed.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link href={`/card?card=${cardId}`} className="rounded-md p-1.5 hover:bg-surface-hover">
          <ArrowLeft size={18} />
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">
          Import bill — <span className="text-accent">{cardName}</span>
        </h1>
      </div>

      {!rows && (
        <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line py-16 text-center hover:bg-elevated  dark:hover:bg-accent">
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          <span className="text-sm font-medium">
            {busy ? "Reading PDF…" : `Choose the ${cardName} bill PDF`}
          </span>
          <span className="max-w-sm text-xs text-muted">
            The file is parsed in your browser and never uploaded — only the
            resulting transactions are saved.
          </span>
          <input
            type="file"
            accept="application/pdf"
            className="hidden"
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          />
        </label>
      )}

      {error && <p className="rounded-lg bg-neg/10 px-4 py-2 text-sm text-neg ">{error}</p>}
      {notice && <p className="rounded-lg bg-accent/10 px-4 py-2 text-sm text-accent ">{notice}</p>}

      {rows && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4 ">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <FileText size={16} className="text-faint" />
              <span>{rows.length} parsed · <b>{included.length}</b> selected</span>
              <span className="text-muted">Selected total: {formatMoney(includedSum)}</span>
              {statementTotal != null && (
                <span className="text-faint">Bill balance: {formatMoney(statementTotal)}</span>
              )}
              {statementTotal != null && Math.abs(statementTotal - includedSum) >= 0.01 && (
                <>
                  <span className="font-medium text-accent">
                    Diff: {formatMoneySigned(statementTotal - includedSum)}
                  </span>
                  <label className="flex items-center gap-1.5 text-ink">
                    <input
                      type="checkbox"
                      checked={createAdjustment}
                      onChange={(e) => setCreateAdjustment(e.target.checked)}
                    />
                    Add “Adjustment” to match bill
                  </label>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <label className="text-sm text-muted">Statement month:</label>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm  ">
                {MONTHS_LONG.map((mm, i) => <option key={mm} value={i + 1}>{mm}</option>)}
              </select>
              <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-20 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm  " />
              <button
                onClick={() => setConfirming(true)}
                disabled={isPending || included.length === 0}
                className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60  "
              >
                {isPending ? "Importing…" : `Import ${included.length}`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-elevated text-left text-muted ">
                  <th className="w-8 px-2 py-2" />
                  <th className="px-2 py-2 font-medium">Card</th>
                  <th className="px-2 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Description</th>
                  <th className="px-2 py-2 font-medium">Parcel</th>
                  <th className="px-2 py-2 font-medium">Type</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  <th className="px-2 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={`border-t border-line transition-colors hover:bg-accent/10   ${r.include ? "" : "opacity-40"}`}>
                    <td className="px-2 py-1">
                      <input type="checkbox" checked={r.include} onChange={(e) => update(i, { include: e.target.checked })} />
                    </td>
                    <td className="px-2 py-1 text-xs text-faint">{r.last4 ? `…${r.last4}` : "—"}</td>
                    <td className="px-2 py-1 text-muted">{r.date ?? "—"}</td>
                    <td className="px-2 py-1">{r.description}</td>
                    <td className="px-2 py-1 tabular-nums text-muted">
                      {r.installmentTotal ? `${r.installmentCurrent}/${r.installmentTotal}` : "—"}
                    </td>
                    <td className="px-2 py-1">
                      <select
                        value={r.type}
                        onChange={(e) => update(i, { type: e.target.value as TxType })}
                        className="rounded border border-line bg-surface px-1 py-0.5 text-xs  "
                      >
                        {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <CategoryInput
                        value={r.category}
                        options={categoryOptions}
                        onChange={(v) => update(i, { category: v })}
                        onCommit={(v) => applyToSimilar(i, v)}
                        className="w-32 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{formatMoney(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setConfirming(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-xl "
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold">Confirm import</h2>
            <p className="mt-2 text-sm text-ink">
              Import <b>{included.length}</b> transaction{included.length === 1 ? "" : "s"} into{" "}
              <b>{MONTHS_LONG[month - 1]} {year}</b>?
            </p>
            <p className="mt-1 text-xs text-muted">
              Installments will be rolled forward to their future months. Make sure the
              statement month above is correct.
            </p>
            {uncategorizedCount > 0 && (
              <p className="mt-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent  ">
                ⚠ <b>{uncategorizedCount}</b> selected transaction{uncategorizedCount === 1 ? " has" : "s have"} no
                category. Import anyway?
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setConfirming(false)}
                className="rounded-lg px-4 py-2 text-sm text-ink hover:bg-surface-hover  "
              >
                Cancel
              </button>
              <button
                onClick={commit}
                disabled={isPending}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60  "
              >
                Import into {MONTHS_LONG[month - 1]} {year}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
