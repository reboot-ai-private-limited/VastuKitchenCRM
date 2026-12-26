'use client';

import { Input } from '@/components/ui/input';
import { DimsInput, type DimsValue } from './size-inputs';

/** The size wanted on a line, and optionally how many whole units to keep aside for it. */
export function CutFields({ label, cut, units, onCut, onUnits, unit, disabled }: {
  label: string;
  cut: DimsValue;
  units: string;
  onCut: (v: Partial<DimsValue>) => void;
  onUnits: (v: string) => void;
  /** What a whole one is counted in. */
  unit?: string | null | undefined;
  disabled?: boolean | undefined;
}) {
  return (
    <fieldset disabled={disabled} className="mt-2 space-y-1.5">
      <span className="text-muted-foreground block text-xs">Cut to (quantity is the number of pieces)</span>
      <DimsInput label={label} value={cut} onChange={onCut} />
      <label className="flex flex-wrap items-center gap-2 text-xs">
        Set aside
        <Input aria-label={`${label}: whole units to set aside`} inputMode="numeric" className="h-8 w-16" value={units} onChange={(e) => onUnits(e.target.value)} />
        whole {unit ?? 'units'} (optional)
      </label>
    </fieldset>
  );
}

/** The units box as sent: empty means none; null is what `unitsOk` refuses. */
export const unitsOf = (text: string): number | null => (text.trim() === '' ? null : Number(text));
export const unitsOk = (text: string) => {
  const n = unitsOf(text);
  return n === null || (Number.isInteger(n) && n >= 0);
};
