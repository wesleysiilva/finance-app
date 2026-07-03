"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { InvestmentYear } from "@/lib/investments/queries";
import { MONTHS, formatMoney } from "@/lib/money";
import { MoneyCell } from "@/components/MoneyCell";
import { setInvestmentEntry, setOpeningBalance } from "@/lib/cashflow/actions";

type Field = "deposit" | "withdrawal" | "yield";
const DB_FIELD: Record<Field, "deposit" | "withdrawal" | "yield_amount"> = {
  deposit: "deposit",
  withdrawal: "withdrawal",
  yield: "yield_amount",
};

export function InvestmentsGrid({ data }: { data: InvestmentYear }) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [rows, setRows] = useState({
    deposit: [...data.deposit],
    withdrawal: [...data.withdrawal],
    yield: [...data.yield],
  });
  const [opening, setOpening] = useState(data.openingInvested);

  // Total invested (running): prev + deposit + yield - withdrawal
  const totalInvested = useMemo(() => {
    const out: number[] = [];
    let bal = opening;
    for (let m = 0; m < 12; m++) {
      bal += rows.deposit[m] + rows.yield[m] - rows.withdrawal[m];
      out.push(bal);
    }
    return out;
  }, [rows, opening]);

  function commit(field: Field, month: number, value: number) {
    setRows((prev) => {
      const next = { ...prev, [field]: [...prev[field]] };
      next[field][month] = value;
      return next;
    });
    startTransition(async () => {
      await setInvestmentEntry({
        year: data.year,
        month: month + 1,
        field: DB_FIELD[field],
        amount: value,
      });
    });
  }

  const years = new Set(data.availableYears);
  years.add(data.year - 1);
  years.add(data.year + 1);
  const yearOptions = [...years].sort((a, b) => b - a);

  const rowTotal = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Investments</h1>
        <select
          value={data.year}
          onChange={(e) => router.push(`/investments?year=${e.target.value}`)}
          className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-neutral-50 text-neutral-500 dark:bg-neutral-900">
              <th className="sticky left-0 z-10 bg-neutral-50 px-3 py-2 text-left font-medium dark:bg-neutral-900">
                Item
              </th>
              {MONTHS.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium">{m}</th>
              ))}
              <th className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            <EditableRow label="Deposit" values={rows.deposit} total={rowTotal(rows.deposit)} onCommit={(m, v) => commit("deposit", m, v)} />
            <EditableRow label="Withdrawal" values={rows.withdrawal} total={rowTotal(rows.withdrawal)} onCommit={(m, v) => commit("withdrawal", m, v)} />
            <EditableRow label="Yield" values={rows.yield} total={rowTotal(rows.yield)} onCommit={(m, v) => commit("yield", m, v)} />
            <tr className="border-t border-black/10 bg-neutral-50 font-semibold dark:border-white/10 dark:bg-neutral-900">
              <td className="sticky left-0 z-10 bg-neutral-50 px-3 py-1.5 text-left dark:bg-neutral-900">
                Total invested
              </td>
              {totalInvested.map((v, m) => (
                <td key={m} className="px-2 py-1.5 text-right tabular-nums">{formatMoney(v)}</td>
              ))}
              <td className="px-3 py-1.5 text-right tabular-nums">{formatMoney(totalInvested[11] ?? 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3 text-sm text-neutral-500">
        <span>Opening invested balance ({data.year}):</span>
        <div className="w-32 rounded-lg border border-black/10 dark:border-white/15">
          <MoneyCell
            value={opening}
            onCommit={(v) => {
              setOpening(v);
              startTransition(async () => { await setOpeningBalance(data.year, "invested", v); });
            }}
          />
        </div>
      </div>
    </div>
  );
}

function EditableRow({
  label,
  values,
  total,
  onCommit,
}: {
  label: string;
  values: number[];
  total: number;
  onCommit: (month: number, value: number) => void;
}) {
  return (
    <tr className="border-t border-black/5 dark:border-white/5">
      <td className="sticky left-0 z-10 bg-white px-3 py-1 text-left font-medium dark:bg-neutral-950">
        {label}
      </td>
      {values.map((v, m) => (
        <td key={m} className="min-w-[72px]">
          <MoneyCell value={v} onCommit={(nv) => onCommit(m, nv)} />
        </td>
      ))}
      <td className="px-3 py-1 text-right font-medium tabular-nums text-neutral-700 dark:text-neutral-300">
        {formatMoney(total)}
      </td>
    </tr>
  );
}
