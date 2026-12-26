'use client';

import { oneNumberUnit, type BoxSize, type Cut } from '@vastu/contracts';
import { Plus, Scissors, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** A size as typed. `sizeUnit` is the product's own unit for anything counted by one number. */
export interface DimsValue {
  length: string;
  width: string;
  height: string;
  sizeUnit: string;
}

const SIDE_UNITS = ['ft', 'in', 'mm'];
const LAST_UNIT = 'cut-size-unit';
const lastUnit = () => (typeof window === 'undefined' ? null : window.localStorage.getItem(LAST_UNIT)) ?? 'ft';

/**
 * One box for a product counted by length, weight or volume; length and width for the rest.
 * Nothing is filled in or worked out.
 */
export function DimsInput({ label, id, unit, value, onChange, invalid }: { label: string; id?: string | undefined; unit: string | null | undefined; value: DimsValue; onChange: (v: Partial<DimsValue>) => void; invalid?: boolean | undefined }) {
  const one = oneNumberUnit(unit);
  // A piece saved with a height keeps it in view.
  const sides = one ? (['length'] as const) : value.height ? (['length', 'width', 'height'] as const) : (['length', 'width'] as const);
  const units = SIDE_UNITS.includes(value.sizeUnit) ? SIDE_UNITS : [...SIDE_UNITS, value.sizeUnit];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {sides.map((k) => (
        <Input key={k} id={k === 'length' ? id : undefined} aria-label={`${label} ${one ? 'size' : k}`} aria-invalid={invalid} placeholder={one ? 'Size' : k[0]!.toUpperCase() + k.slice(1)} inputMode="decimal" className="h-9 w-24" value={value[k]} onChange={(e) => onChange({ [k]: e.target.value })} />
      ))}
      {one ? (
        <span className="text-sm">{value.sizeUnit}</span>
      ) : (
        <select
          aria-label={`${label} unit`}
          className="border-input bg-background h-9 rounded-md border px-2 text-sm"
          value={value.sizeUnit}
          onChange={(e) => {
            window.localStorage.setItem(LAST_UNIT, e.target.value);
            onChange({ sizeUnit: e.target.value });
          }}
        >
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export const blankDims = (unit: string | null | undefined): DimsValue => ({ length: '', width: '', height: '', sizeUnit: oneNumberUnit(unit) ? unit! : lastUnit() });
export const dimsOf = (b: BoxSize): DimsValue => ({ length: String(b.length), width: b.width ? String(b.width) : '', height: b.height ? String(b.height) : '', sizeUnit: b.unit });
export const dimsTyped = (v: DimsValue) => [v.length, v.width, v.height].some((x) => x.trim() !== '');

/** The size as typed; null without a length, or when a box holds something that is not a size. */
export const boxOf = (v: DimsValue): BoxSize | null => {
  const [length, width, height] = [v.length, v.width, v.height].map((x) => (x.trim() === '' ? null : Number(x))) as [number | null, number | null, number | null];
  if (!length || [length, width, height].some((n) => n !== null && !(n > 0))) return null;
  return { length, width, height, unit: v.sizeUnit };
};

export type SizeRow = DimsValue & { key: number; locationId: string };
let seq = 0;
export const sizeRow = (unit: string | null | undefined, locationId = ''): SizeRow => ({ ...blankDims(unit), key: ++seq, locationId });

/** One row per piece: its size, and its rack when `locations` are given. */
export function SizeRows({ label, unit, rows, onChange, locations }: { label: string; unit: string | null | undefined; rows: SizeRow[]; onChange: (rows: SizeRow[]) => void; locations?: { id: string; name: string }[] | undefined }) {
  const patch = (key: number, p: Partial<SizeRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const last = rows[rows.length - 1];
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.key} className="flex flex-wrap items-center gap-2">
          <DimsInput label={`${label} ${i + 1}`} unit={unit} value={r} onChange={(p) => patch(r.key, p)} />
          {locations && (
            <select aria-label={`${label} ${i + 1} rack`} className="border-input bg-background h-9 rounded-md border px-2 text-sm" value={r.locationId} onChange={(e) => patch(r.key, { locationId: e.target.value })}>
              <option value="">Keep in…</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          {rows.length > 1 && (
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
              <X />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, sizeRow(unit, last?.locationId)])}>
        <Plus /> Another piece
      </Button>
    </div>
  );
}

/** What to cut, as typed: a size and how many of it. */
export type CutRow = DimsValue & { key: number; count: string };
const cutRow = (unit: string | null | undefined): CutRow => ({ ...blankDims(unit), key: ++seq, count: '1' });
export const cutRows = (cuts: readonly Cut[]): CutRow[] => cuts.map((c) => ({ ...dimsOf(c.size), key: ++seq, count: String(c.count) }));

/** The rows as sent, empty ones left out; null when one is only half typed. */
export function cutsOf(rows: CutRow[]): Cut[] | null {
  const out: Cut[] = [];
  for (const r of rows.filter(dimsTyped)) {
    const size = boxOf(r);
    const count = Number(r.count);
    if (!size || !Number.isInteger(count) || count < 1) return null;
    out.push({ size, count });
  }
  return out;
}

/** The "Cut piece" button on an order or BOQ line, and the sizes once pressed. */
export function CutFields({ label, unit, rows, onChange, disabled }: { label: string; unit: string | null | undefined; rows: CutRow[]; onChange: (rows: CutRow[]) => void; disabled?: boolean | undefined }) {
  const patch = (key: number, p: Partial<CutRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  if (disabled && rows.length === 0) return null;
  if (rows.length === 0) {
    return (
      <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => onChange([cutRow(unit)])}>
        <Scissors /> Cut piece
      </Button>
    );
  }
  return (
    <fieldset disabled={disabled} className="mt-2 space-y-2">
      <span className="text-muted-foreground block text-xs">Cut these pieces from it</span>
      {rows.map((r, i) => (
        <div key={r.key} className="flex flex-wrap items-center gap-2">
          <DimsInput label={`${label} cut ${i + 1}`} unit={unit} value={r} onChange={(p) => patch(r.key, p)} />
          <label className="flex items-center gap-1.5 text-xs">
            How many
            <Input aria-label={`${label} cut ${i + 1}: how many`} inputMode="numeric" className="h-9 w-16" value={r.count} onChange={(e) => patch(r.key, { count: e.target.value })} />
          </label>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label} cut ${i + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
            <X />
          </Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, { ...cutRow(unit), sizeUnit: rows[rows.length - 1]!.sizeUnit }])}>
        <Plus /> Another size
      </Button>
    </fieldset>
  );
}
