'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Small charts in plain HTML and SVG. Colours are the validated categorical order (blue, orange,
 * aqua, yellow, magenta) plus grey for "Other"; single-series marks use the brand colour. Every value
 * is also written out or in a table, so nothing depends on colour or on hovering.
 */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'] as const;
export const OTHER = '#8a9996';

export function ChartCard({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn('bg-card min-w-0 space-y-3 rounded-xl border p-4', className)}>
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export const Nothing = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground py-6 text-center">{children}</p>;

/** Horizontal bars, biggest first. */
export function BarList({ rows, format }: { rows: Array<{ key: string; label: string; value: number }>; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${format(r.value)}`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{r.label}</span>
            <span className="tabular shrink-0">{format(r.value)}</span>
          </div>
          <div className="bg-muted mt-1 h-2 rounded-sm">
            <div className="bg-primary h-2 rounded-r-sm" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Columns for one or two series over the same labels. */
export function Columns({
  labels,
  series,
  format,
}: {
  labels: string[];
  series: Array<{ name: string; color: string; values: number[] }>;
  format: (n: number) => string;
}) {
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  return (
    <div className="space-y-2">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 text-xs">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground tabular text-xs">{format(max)}</p>
      <div className="flex h-40 items-end gap-1.5 border-b border-t" role="img" aria-label="Column chart. The figures are in the table below.">
        {labels.map((label, i) => (
          <div key={label} className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5">
            {series.map((s) => {
              const v = s.values[i] ?? 0;
              return (
                <div
                  key={s.name}
                  title={`${label} · ${s.name}: ${format(v)}`}
                  className="max-w-6 flex-1 rounded-t-sm"
                  style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0, background: s.color }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="text-muted-foreground flex gap-1.5 text-[0.6875rem]">
        {labels.map((label, i) => (
          // With many columns only every other one is named, so names never collide.
          <span key={label} className="min-w-0 flex-1 text-center whitespace-nowrap">
            {labels.length <= 8 || i % 2 === 0 ? label : ''}
          </span>
        ))}
      </div>
      <DataTable head={['Period', ...series.map((s) => s.name)]} rows={labels.map((l, i) => [l, ...series.map((s) => format(s.values[i] ?? 0))])} />
    </div>
  );
}

/** Share of a whole: at most five slices and "Other". The legend carries the figures. */
export function Donut({ rows, format }: { rows: Array<{ key: string; label: string; value: number }>; format: (n: number) => string }) {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const rest = sorted.slice(5).reduce((n, r) => n + r.value, 0);
  const slices = [
    ...sorted.slice(0, 5).map((r, i) => ({ ...r, color: SERIES[i]! as string })),
    ...(rest > 0 ? [{ key: 'other', label: 'Other', value: rest, color: OTHER }] : []),
  ];
  const sum = slices.reduce((n, s) => n + s.value, 0);
  const R = 15.9155; // circumference 100, so a dash length is a percentage
  let start = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 42 42" className="size-36 shrink-0 -rotate-90" role="img" aria-label="Donut chart. The figures are listed beside it.">
        {slices.map((s) => {
          const share = (s.value / sum) * 100;
          const offset = -start;
          start += share;
          // A thin gap of surface between slices.
          const dash = slices.length > 1 ? Math.max(share - 0.6, 0.2) : share;
          return (
            <circle key={s.key} cx="21" cy="21" r={R} fill="none" stroke={s.color} strokeWidth="6" strokeDasharray={`${dash} ${100 - dash}`} strokeDashoffset={offset}>
              <title>{`${s.label}: ${format(s.value)} (${Math.round(share)}%)`}</title>
            </circle>
          );
        })}
      </svg>
      <ul className="min-w-56 flex-1 space-y-1.5">
        {slices.map((s) => (
          <li key={s.key} className="flex items-baseline gap-2">
            <span aria-hidden className="size-2.5 shrink-0 self-center rounded-sm" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="tabular">{format(s.value)}</span>
            <span className="text-muted-foreground tabular w-9 text-right text-xs">{Math.round((s.value / sum) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <details className="text-xs">
      <summary className="text-muted-foreground cursor-pointer">Show as table</summary>
      <table className="mt-2 w-full">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={cn('text-muted-foreground py-1 font-medium', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-t">
              {r.map((c, i) => (
                <td key={head[i]} className={cn('tabular py-1', i > 0 && 'text-right')}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
