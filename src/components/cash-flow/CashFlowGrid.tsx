"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Lock } from "lucide-react";
import type { CashFlowYear, Direction } from "@/lib/types";
import { MONTHS, formatMoney, formatMoneySigned } from "@/lib/money";
import { MoneyCell } from "@/components/MoneyCell";
import {
  addCashFlowLine,
  deleteCashFlowLine,
  renameCashFlowLine,
  seedDefaultLines,
  setCashFlowEntry,
  setOpeningBalance,
} from "@/lib/cashflow/actions";

export function CashFlowGrid({ data }: { data: CashFlowYear }) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // Local mirror of the amounts so edits feel instant.
  const [amounts, setAmounts] = useState<Record<string, number[]>>(
    () => structuredClone(data.amounts),
  );
  const [opening, setOpening] = useState(data.opening.checking);

  const outflows = data.lines.filter((l) => l.direction === "outflow");
  const inflows = data.lines.filter((l) => l.direction === "inflow");

  const sum = (lines: typeof data.lines, month: number) =>
    lines.reduce((acc, l) => acc + (amounts[l.id]?.[month] ?? 0), 0);

  const monthly = useMemo(() => {
    const out: number[] = [];
    const inc: number[] = [];
    const net: number[] = [];
    const running: number[] = [];
    let bal = opening;
    for (let m = 0; m < 12; m++) {
      const o = sum(outflows, m);
      const i = sum(inflows, m);
      out.push(o);
      inc.push(i);
      net.push(i - o);
      bal += i - o;
      running.push(bal);
    }
    return { out, inc, net, running };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amounts, opening, data.lines]);

  function commitEntry(lineId: string, month: number, value: number) {
    setAmounts((prev) => {
      const next = { ...prev, [lineId]: [...(prev[lineId] ?? Array(12).fill(0))] };
      next[lineId][month] = value;
      return next;
    });
    startTransition(async () => {
      await setCashFlowEntry({ lineId, year: data.year, month: month + 1, amount: value });
    });
  }

  const rowTotal = (lineId: string) =>
    (amounts[lineId] ?? []).reduce((a, b) => a + b, 0);

  if (data.lines.length === 0) {
    return (
      <EmptyState
        onSeed={() => startTransition(async () => { await seedDefaultLines(); router.refresh(); })}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Header data={data} />

      <div className="overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-neutral-50 text-neutral-500 dark:bg-neutral-900">
              <th className="sticky left-0 z-10 bg-neutral-50 px-3 py-2 text-left font-medium dark:bg-neutral-900">
                Line
              </th>
              {MONTHS.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium">{m}</th>
              ))}
              <th className="px-3 py-2 text-right font-medium">Total</th>
              <th className="w-8" />
            </tr>
          </thead>

          <tbody>
            <SectionLabel label="Outflows" />
            {outflows.map((line) => (
              <LineRow
                key={line.id}
                name={line.name}
                locked={line.kind === "card_link"}
                values={amounts[line.id] ?? Array(12).fill(0)}
                total={rowTotal(line.id)}
                onCommit={(m, v) => commitEntry(line.id, m, v)}
                onRename={(name) => startTransition(async () => { await renameCashFlowLine(line.id, name); })}
                onDelete={() => startTransition(async () => { await deleteCashFlowLine(line.id); router.refresh(); })}
              />
            ))}
            <TotalRow label="Total outflows" values={monthly.out} total={monthly.out.reduce((a, b) => a + b, 0)} />

            <SectionLabel label="Inflows" />
            {inflows.map((line) => (
              <LineRow
                key={line.id}
                name={line.name}
                values={amounts[line.id] ?? Array(12).fill(0)}
                total={rowTotal(line.id)}
                onCommit={(m, v) => commitEntry(line.id, m, v)}
                onRename={(name) => startTransition(async () => { await renameCashFlowLine(line.id, name); })}
                onDelete={() => startTransition(async () => { await deleteCashFlowLine(line.id); router.refresh(); })}
              />
            ))}
            <TotalRow label="Total inflows" values={monthly.inc} total={monthly.inc.reduce((a, b) => a + b, 0)} />

            <TotalRow label="Net" values={monthly.net} total={monthly.net.reduce((a, b) => a + b, 0)} signed emphasize />
            <TotalRow label="Running balance" values={monthly.running} total={monthly.running[11] ?? 0} signed muted />
          </tbody>
        </table>
      </div>

      <AddLine
        onAdd={(name, direction) =>
          startTransition(async () => { await addCashFlowLine({ name, direction }); router.refresh(); })
        }
      />

      <OpeningBalanceRow
        year={data.year}
        value={opening}
        onCommit={(v) => {
          setOpening(v);
          startTransition(async () => { await setOpeningBalance(data.year, "checking", v); });
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Header({ data }: { data: CashFlowYear }) {
  const router = useRouter();
  const years = new Set(data.availableYears);
  years.add(data.year - 1);
  years.add(data.year + 1);
  const options = [...years].sort((a, b) => b - a);

  return (
    <div className="flex items-center justify-between">
      <h1 className="text-xl font-semibold tracking-tight">Cash Flow</h1>
      <select
        value={data.year}
        onChange={(e) => router.push(`/cash-flow?year=${e.target.value}`)}
        className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
      >
        {options.map((y) => (
          <option key={y} value={y}>{y}</option>
        ))}
      </select>
    </div>
  );
}

function SectionLabel({ label }: { label: string }) {
  return (
    <tr>
      <td
        colSpan={15}
        className="sticky left-0 bg-neutral-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:bg-neutral-800"
      >
        {label}
      </td>
    </tr>
  );
}

function LineRow({
  name,
  values,
  total,
  onCommit,
  onRename,
  onDelete,
  locked,
}: {
  name: string;
  values: number[];
  total: number;
  onCommit: (month: number, value: number) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  locked?: boolean;
}) {
  return (
    <tr className="border-t border-black/5 hover:bg-neutral-50/50 dark:border-white/5 dark:hover:bg-neutral-900/50">
      <td className="sticky left-0 z-10 bg-white px-1 dark:bg-neutral-950">
        <div className="flex items-center gap-1">
          {locked && <Lock size={12} className="shrink-0 text-neutral-400" />}
          <input
            defaultValue={name}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== name) onRename(v);
              else e.target.value = name;
            }}
            className="w-40 bg-transparent px-2 py-1 text-sm font-medium outline-none focus:rounded focus:bg-blue-50 dark:focus:bg-blue-950"
          />
        </div>
      </td>
      {values.map((v, m) => (
        <td key={m} className="min-w-[72px]">
          <MoneyCell value={v} disabled={locked} onCommit={(nv) => onCommit(m, nv)} />
        </td>
      ))}
      <td className="px-3 py-1 text-right text-sm font-medium tabular-nums text-neutral-700 dark:text-neutral-300">
        {formatMoney(total)}
      </td>
      <td className="px-1">
        {!locked && (
          <button
            onClick={onDelete}
            title="Delete line"
            className="rounded p-1 text-neutral-300 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950"
          >
            <Trash2 size={14} />
          </button>
        )}
      </td>
    </tr>
  );
}

function TotalRow({
  label,
  values,
  total,
  signed,
  emphasize,
  muted,
}: {
  label: string;
  values: number[];
  total: number;
  signed?: boolean;
  emphasize?: boolean;
  muted?: boolean;
}) {
  const fmt = signed ? formatMoneySigned : formatMoney;
  return (
    <tr
      className={`border-t border-black/10 dark:border-white/10 ${
        emphasize ? "bg-neutral-50 font-semibold dark:bg-neutral-900" : ""
      } ${muted ? "text-neutral-500" : ""}`}
    >
      <td className="sticky left-0 z-10 bg-inherit px-3 py-1.5 text-left text-sm font-medium">
        {label}
      </td>
      {values.map((v, m) => (
        <td
          key={m}
          className={`px-2 py-1.5 text-right text-sm tabular-nums ${
            signed && v < 0 ? "text-red-600 dark:text-red-400" : ""
          }`}
        >
          {fmt(v)}
        </td>
      ))}
      <td className="px-3 py-1.5 text-right text-sm tabular-nums">{fmt(total)}</td>
      <td />
    </tr>
  );
}

function AddLine({ onAdd }: { onAdd: (name: string, direction: Direction) => void }) {
  const [name, setName] = useState("");
  const [direction, setDirection] = useState<Direction>("outflow");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const v = name.trim();
        if (!v) return;
        onAdd(v, direction);
        setName("");
      }}
      className="flex items-center gap-2"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="New line name…"
        className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
      />
      <select
        value={direction}
        onChange={(e) => setDirection(e.target.value as Direction)}
        className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
      >
        <option value="outflow">Outflow</option>
        <option value="inflow">Inflow</option>
      </select>
      <button
        type="submit"
        className="flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900"
      >
        <Plus size={15} /> Add line
      </button>
    </form>
  );
}

function OpeningBalanceRow({
  year,
  value,
  onCommit,
}: {
  year: number;
  value: number;
  onCommit: (value: number) => void;
}) {
  return (
    <div className="flex items-center gap-3 text-sm text-neutral-500">
      <span>Opening checking balance ({year}):</span>
      <div className="w-32 rounded-lg border border-black/10 dark:border-white/15">
        <MoneyCell value={value} onCommit={onCommit} />
      </div>
    </div>
  );
}

function EmptyState({ onSeed }: { onSeed: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-black/15 py-20 text-center dark:border-white/15">
      <h2 className="text-lg font-semibold">No cash-flow lines yet</h2>
      <p className="mt-1 max-w-sm text-sm text-neutral-500">
        Start with a default set of lines (rent, power, internet, salary…) and
        edit from there, or add your own.
      </p>
      <button
        onClick={onSeed}
        className="mt-6 flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900"
      >
        <Plus size={16} /> Add default lines
      </button>
    </div>
  );
}
