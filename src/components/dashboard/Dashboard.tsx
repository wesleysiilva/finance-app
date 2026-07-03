"use client";

import { useRouter } from "next/navigation";
import type { DashboardData } from "@/lib/dashboard/queries";
import { MONTHS, formatMoney, formatMoneySigned } from "@/lib/money";

export function Dashboard({ data }: { data: DashboardData }) {
  const router = useRouter();
  const years = new Set(data.availableYears);
  years.add(data.year - 1);
  years.add(data.year + 1);
  const yearOptions = [...years].sort((a, b) => b - a);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <select
          value={data.year}
          onChange={(e) => router.push(`/dashboard?year=${e.target.value}`)}
          className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm dark:border-white/15 dark:bg-neutral-900"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Inflow" value={formatMoney(data.yearInflow)} tone="pos" />
        <Kpi label="Outflow" value={formatMoney(data.yearOutflow)} tone="neg" />
        <Kpi label="Net" value={formatMoneySigned(data.yearNet)} tone={data.yearNet >= 0 ? "pos" : "neg"} />
        <Kpi label="End balance" value={formatMoney(data.endBalance)} />
        <Kpi label="Invested" value={formatMoney(data.endInvested)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Net per month">
          <NetBars months={data.months} />
        </Panel>
        <Panel title="Running balance">
          <BalanceLine months={data.months} />
        </Panel>
      </div>

      <Panel title="Card spend by category">
        <CategoryBars categories={data.categories} />
      </Panel>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "pos" | "neg" }) {
  const color = tone === "pos" ? "text-green-600 dark:text-green-400" : tone === "neg" ? "text-red-600 dark:text-red-400" : "";
  return (
    <div className="rounded-xl border border-black/10 p-3 dark:border-white/10">
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-black/10 p-4 dark:border-white/10">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</h3>
      {children}
    </div>
  );
}

function NetBars({ months }: { months: DashboardData["months"] }) {
  const max = Math.max(1, ...months.map((m) => Math.abs(m.net)));
  return (
    <div className="flex h-48 items-stretch gap-1">
      {months.map((m, i) => {
        const pct = (Math.abs(m.net) / max) * 50; // half-height for each direction
        const pos = m.net >= 0;
        return (
          <div key={i} className="group relative flex flex-1 flex-col items-center justify-center">
            <div className="flex h-full w-full flex-col justify-center">
              <div className="flex h-1/2 items-end justify-center">
                {pos && <div className="w-full max-w-6 rounded-t bg-green-500/80" style={{ height: `${pct}%` }} />}
              </div>
              <div className="flex h-1/2 items-start justify-center">
                {!pos && <div className="w-full max-w-6 rounded-b bg-red-500/80" style={{ height: `${pct}%` }} />}
              </div>
            </div>
            <span className="mt-1 text-[10px] text-neutral-400">{MONTHS[i]}</span>
            <div className="pointer-events-none absolute -top-6 z-10 hidden whitespace-nowrap rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] text-white group-hover:block dark:bg-neutral-700">
              {formatMoneySigned(m.net)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BalanceLine({ months }: { months: DashboardData["months"] }) {
  const W = 320;
  const H = 160;
  const P = 8;
  const vals = months.map((m) => m.balance);
  const min = Math.min(0, ...vals);
  const max = Math.max(1, ...vals);
  const x = (i: number) => P + (i * (W - 2 * P)) / 11;
  const y = (v: number) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  const points = vals.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const zeroY = y(0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full">
      {min < 0 && <line x1={P} y1={zeroY} x2={W - P} y2={zeroY} stroke="currentColor" className="text-neutral-300 dark:text-neutral-700" strokeDasharray="3 3" />}
      <polyline points={points} fill="none" stroke="currentColor" className="text-blue-500" strokeWidth={2} />
      {vals.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={2.5} className="fill-blue-500" />
      ))}
      {months.map((m, i) => (
        <text key={i} x={x(i)} y={H - 1} textAnchor="middle" className="fill-neutral-400 text-[8px]">{MONTHS[i][0]}</text>
      ))}
    </svg>
  );
}

function CategoryBars({ categories }: { categories: DashboardData["categories"] }) {
  if (categories.length === 0) {
    return <p className="text-sm text-neutral-400">No card spending yet.</p>;
  }
  const max = Math.max(...categories.map((c) => c.sum));
  return (
    <div className="space-y-1.5">
      {categories.slice(0, 15).map((c) => (
        <div key={c.name} className="flex items-center gap-2 text-sm">
          <span className="w-28 shrink-0 truncate text-neutral-600 dark:text-neutral-300">{c.name}</span>
          <div className="h-4 flex-1 overflow-hidden rounded bg-neutral-100 dark:bg-neutral-800">
            <div className="h-full rounded bg-blue-500/70" style={{ width: `${(c.sum / max) * 100}%` }} />
          </div>
          <span className="w-24 shrink-0 text-right tabular-nums text-neutral-500">{formatMoney(c.sum)}</span>
        </div>
      ))}
    </div>
  );
}
