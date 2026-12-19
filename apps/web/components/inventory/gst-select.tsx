'use client';

import { useMasters } from '@/lib/api/inventory';

/** A line's GST: one of the slabs in the GST master. A saved percent that is no longer a slab is still offered. */
export function GstSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (percent: number) => void;
}) {
  const gst = useMasters('gst');
  const slabs = [...new Set((gst.data?.items ?? []).map((g) => g.percent).filter((p): p is number => p != null))].sort((a, b) => a - b);
  if (value !== null && !slabs.includes(value)) slabs.push(value);
  return (
    <select
      aria-label={label}
      className="border-input bg-background h-9 w-full rounded-md border px-2 text-right text-sm"
      value={value === null ? '' : String(value)}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {value === null && <option value="">—</option>}
      {slabs.map((p) => (
        <option key={p} value={p}>
          {p}%
        </option>
      ))}
    </select>
  );
}
