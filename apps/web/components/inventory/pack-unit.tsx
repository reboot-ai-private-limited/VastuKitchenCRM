'use client';

import { fromStock, toStock, type UnitChoice } from '@vastu/contracts';

/** Which unit a quantity is typed in. It is always saved in the product's stock unit. */
export function UnitSelect({ label, unit, choices, entry, disabled, onChange }: {
  label: string;
  unit: string | null;
  choices: UnitChoice[];
  entry: UnitChoice | null;
  disabled?: boolean;
  onChange: (entry: UnitChoice | null) => void;
}) {
  // A saved line may use a pack size the product no longer has.
  const all = entry && !choices.some((c) => c.name === entry.name && c.size === entry.size) ? [...choices, entry] : choices;
  return (
    <select
      aria-label={label}
      className="border-input bg-background mt-1 block h-8 w-full rounded-md border px-1 text-xs"
      value={entry ? all.findIndex((c) => c.name === entry.name && c.size === entry.size) : -1}
      disabled={disabled}
      onChange={(e) => onChange(all[Number(e.target.value)] ?? null)}
    >
      <option value={-1}>{unit ?? 'pcs'}</option>
      {all.map((c, i) => (
        <option key={`${c.name}-${c.size}`} value={i}>
          {c.name} ({Math.round(c.size * 10000) / 10000} {unit})
        </option>
      ))}
    </select>
  );
}

/** The same amount, written in another unit. Text that is not a number stays as typed. */
export function retype(text: string, from: UnitChoice | null, to: UnitChoice | null): string {
  const n = Number(text.replace(/,/g, ''));
  if (text.trim() === '' || !Number.isFinite(n)) return text;
  return String(fromStock(n * (from?.size ?? 1), to?.size ?? 1));
}

/** A typed number as stock units. */
export const inStockUnit = (n: number | null, entry: UnitChoice | null): number | null => (n === null || !entry ? n : toStock(n, entry.size));

/** A saved line opens in the unit it was typed in, unless that would not give the same amount back. */
export function openedIn(entry: UnitChoice | null, ...amounts: number[]): UnitChoice | null {
  return entry && amounts.every((a) => toStock(fromStock(a, entry.size), entry.size) === a) ? entry : null;
}
export const shownIn = (amount: number, entry: UnitChoice | null) => String(entry ? fromStock(amount, entry.size) : amount);

/** What a product's price pack starts a new line in. */
export const startsIn = (v: { per?: number | undefined; perName?: string | null | undefined }): UnitChoice | null =>
  v.per && v.per !== 1 && v.perName ? { name: v.perName, size: v.per } : null;
