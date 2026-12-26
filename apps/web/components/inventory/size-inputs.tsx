'use client';

import { SIZE_UNITS, type BoxSize, type SizeUnit } from '@vastu/contracts';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface DimsValue {
  length: string;
  width: string;
  height: string;
  sizeUnit: SizeUnit;
}

/** Length, width and height as typed, in one unit. All optional: nothing is filled in or worked out. */
export function DimsInput({ label, id, value, onChange, invalid }: { label: string; id?: string | undefined; value: DimsValue; onChange: (v: Partial<DimsValue>) => void; invalid?: boolean | undefined }) {
  const box = 'h-9 w-24';
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(['length', 'width', 'height'] as const).map((k) => (
        <Input key={k} id={k === 'length' ? id : undefined} aria-label={`${label} ${k}`} aria-invalid={invalid} placeholder={k[0]!.toUpperCase() + k.slice(1)} inputMode="decimal" className={box} value={value[k]} onChange={(e) => onChange({ [k]: e.target.value })} />
      ))}
      <select aria-label={`${label} unit`} className="border-input bg-background h-9 rounded-md border px-2 text-sm" value={value.sizeUnit} onChange={(e) => onChange({ sizeUnit: e.target.value as SizeUnit })}>
        {SIZE_UNITS.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>
    </div>
  );
}

export const blankDims = (unit: SizeUnit = 'mm'): DimsValue => ({ length: '', width: '', height: '', sizeUnit: unit });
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
export const sizeRow = (unit?: SizeUnit, locationId = ''): SizeRow => ({ ...blankDims(unit), key: ++seq, locationId });

/** One row per piece: its size, and its rack when `locations` are given. */
export function SizeRows({ label, rows, onChange, locations }: { label: string; rows: SizeRow[]; onChange: (rows: SizeRow[]) => void; locations?: { id: string; name: string }[] | undefined }) {
  const patch = (key: number, p: Partial<SizeRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const last = rows[rows.length - 1];
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.key} className="flex flex-wrap items-center gap-2">
          <DimsInput label={`${label} ${i + 1}`} value={r} onChange={(p) => patch(r.key, p)} />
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
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, sizeRow(last?.sizeUnit, last?.locationId)])}>
        <Plus /> Another piece
      </Button>
    </div>
  );
}
