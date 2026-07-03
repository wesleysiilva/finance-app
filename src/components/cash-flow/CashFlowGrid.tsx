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

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-elevated text-muted ">
              <th className="sticky left-0 z-10 bg-elevated px-3 py-2 text-left font-medium ">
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
                locked={line.kind === "card_link" || line.kind === "pix_link"}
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
        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm  "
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
    <tr className="bg-surface-hover">
      <td className="sticky left-0 z-20 bg-surface-hover px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted whitespace-nowrap">
        {label}
      </td>
      <td colSpan={14} className="bg-surface-hover" />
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
    <tr className="border-t border-line">
      <td className="sticky left-0 z-10 bg-surface px-1">
        <div className="flex items-center gap-1">
          {locked && <Lock size={12} className="shrink-0 text-faint" />}
          <input
            defaultValue={name}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== name) onRename(v);
              else e.target.value = name;
            }}
            className="w-40 bg-transparent px-2 py-1 text-sm font-medium outline-none focus:rounded focus:bg-accent/10 "
          />
        </div>
      </td>
      {values.map((v, m) => (
        <td key={m} className="min-w-[72px]">
          <MoneyCell value={v} disabled={locked} onCommit={(nv) => onCommit(m, nv)} />
        </td>
      ))}
      <td className="px-3 py-1 text-right text-sm font-medium tabular-nums text-ink whitespace-nowrap">
        {formatMoney(total)}
      </td>
      <td className="px-1">
        {!locked && (
          <button
            onClick={onDelete}
            title="Delete line"
            className="rounded p-1 text-faint hover:bg-surface-hover hover:text-neg "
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
  const rowBg = emphasize ? "bg-elevated" : "bg-surface";
  return (
    <tr
      className={`border-t border-line ${rowBg} ${
        emphasize ? "font-semibold" : ""
      } ${muted ? "text-muted" : ""}`}
    >
      <td className={`sticky left-0 z-10 ${rowBg} px-3 py-1.5 text-left text-sm font-medium whitespace-nowrap`}>
        {label}
      </td>
      {values.map((v, m) => (
        <td
          key={m}
          className={`px-2 py-1.5 text-right text-sm tabular-nums whitespace-nowrap ${
            signed && v < 0 ? "text-neg" : signed && v > 0 ? "text-pos" : ""
          }`}
        >
          {fmt(v)}
        </td>
      ))}
      <td className="px-3 py-1.5 text-right text-sm tabular-nums whitespace-nowrap">{fmt(total)}</td>
      <td className={rowBg} />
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
        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm  "
      />
      <select
        value={direction}
        onChange={(e) => setDirection(e.target.value as Direction)}
        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm  "
      >
        <option value="outflow">Outflow</option>
        <option value="inflow">Inflow</option>
      </select>
      <button
        type="submit"
        className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover  "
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
    <div className="flex items-center gap-3 text-sm text-muted">
      <span>Opening checking balance ({year}):</span>
      <div className="w-32 rounded-lg border border-line">
        <MoneyCell value={value} onCommit={onCommit} />
      </div>
    </div>
  );
}

function EmptyState({ onSeed }: { onSeed: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line py-20 text-center ">
      <h2 className="text-lg font-semibold">No cash-flow lines yet</h2>
      <p className="mt-1 max-w-sm text-sm text-muted">
        Start with a default set of lines (rent, power, internet, salary…) and
        edit from there, or add your own.
      </p>
      <button
        onClick={onSeed}
        className="mt-6 flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover  "
      >
        <Plus size={16} /> Add default lines
      </button>
    </div>
  );
}
