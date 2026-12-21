'use client';

/** One "Status" dropdown for the order and transfer lists. `null` is "all". */
export function StatusFilter<T extends string>({
  value,
  options,
  onChange,
  allLabel = 'All statuses',
}: {
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (v: T | null) => void;
  allLabel?: string;
}) {
  return (
    <select
      aria-label={allLabel.replace('All ', '')}
      className="border-input bg-card h-9 rounded-md border px-3 text-sm"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as T))}
    >
      <option value="">{allLabel}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
