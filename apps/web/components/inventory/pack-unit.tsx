'use client';

/** pcs or boxes: which one a quantity is typed in. It is always saved in pieces. */
export function PackSelect({ label, per, packName, unit, packed, disabled, onChange }: {
  label: string;
  per: number;
  packName: string | null;
  unit: string | null;
  packed: boolean;
  disabled?: boolean;
  onChange: (packed: boolean) => void;
}) {
  return (
    <select
      aria-label={label}
      className="border-input bg-background mt-1 block h-8 w-full rounded-md border px-1 text-xs"
      value={packed ? 'pack' : 'one'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === 'pack')}
    >
      <option value="one">{unit ?? 'pcs'}</option>
      <option value="pack">{packName ?? 'Pack'} of {per}</option>
    </select>
  );
}

/** The same amount, written in the other unit. Text that is not a number stays as typed. */
export function repack(text: string, per: number, toPacks: boolean): string {
  const n = Number(text.replace(/,/g, ''));
  if (text.trim() === '' || !Number.isFinite(n)) return text;
  return String(Math.round((toPacks ? n / per : n * per) * 10000) / 10000);
}

/** How a saved quantity of pieces opens: in packs when it is a whole number of them. */
export const opensPacked = (pieces: number, per: number) => per > 1 && pieces % per === 0;
