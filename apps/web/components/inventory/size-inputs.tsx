'use client';

import { joinFeet, splitFeet, SIZE_UNITS, type SizeUnit } from '@vastu/contracts';
import { useState } from 'react';
import { Input } from '@/components/ui/input';

/** One measurement typed as feet and inches. Holds its own text: give it a new `key` to reset it. */
export function FeetInput({ label, id, value, onChange, invalid }: { label: string; id?: string | undefined; value: number | null; onChange: (feet: number | null) => void; invalid?: boolean | undefined }) {
  const start = value ? splitFeet(value) : null;
  const [ft, setFt] = useState(start?.ft ? String(start.ft) : '');
  const [inch, setInch] = useState(start?.inch ? String(start.inch) : '');
  const change = (f: string, i: string) => {
    setFt(f);
    setInch(i);
    const feet = joinFeet(Number(f || 0), Number(i || 0));
    onChange(feet > 0 ? feet : null);
  };
  const box = 'h-8 w-14 px-2';
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <Input id={id} aria-label={`${label}, feet`} aria-invalid={invalid} inputMode="decimal" className={box} value={ft} onChange={(e) => change(e.target.value, inch)} />
      ft
      <Input aria-label={`${label}, inches`} aria-invalid={invalid} inputMode="decimal" className={box} value={inch} onChange={(e) => change(ft, e.target.value)} />
      in
    </span>
  );
}

export interface SizeValue {
  length: number | null;
  width: number | null;
}

/** A bar's length, or a sheet's two sides. */
export function SizeInput({ label, id, sheet, value, onChange, invalid }: { label: string; id?: string | undefined; sheet: boolean; value: SizeValue; onChange: (v: SizeValue) => void; invalid?: boolean | undefined }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <FeetInput id={id} label={`${label} length`} value={value.length} invalid={invalid} onChange={(length) => onChange({ ...value, length })} />
      {sheet && (
        <>
          <span className="text-muted-foreground text-xs">×</span>
          <FeetInput label={`${label} width`} value={value.width} invalid={invalid} onChange={(width) => onChange({ ...value, width })} />
        </>
      )}
    </span>
  );
}

export const sizeReady = (v: SizeValue, sheet: boolean) => !!v.length && (!sheet || !!v.width);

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
