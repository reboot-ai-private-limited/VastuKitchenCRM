'use client';

import type { ReturnFiltersDto } from '@vastu/contracts';
import { Search, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Input } from '@/components/ui/input';
import { useDebounced } from '@/hooks/use-debounced';
import type { StockListFilters } from '@/lib/api/inventory';

// On a wide screen everything stays on one row: the dropdowns share what is left.
const sel = 'border-input bg-card h-9 min-w-0 rounded-md border px-2 text-sm lg:w-0 lg:flex-1';

/** The picked filters, with the typed search applied a moment after typing stops. */
export function useStockFilters() {
  const [picked, setPicked] = useState<StockListFilters>({});
  const [text, setText] = useState('');
  const search = useDebounced(text.trim(), 250) || undefined;
  return {
    filters: { ...picked, search },
    text,
    setText,
    set: (patch: StockListFilters) => setPicked((p) => ({ ...p, ...patch })),
    clear: () => {
      setPicked({});
      setText('');
    },
  };
}

/** One row: search, the page's Type and Status, then customer/vendor, project, product and dates. */
export function StockFilterBar({
  state,
  options,
  partyLabel,
  order,
  children,
}: {
  state: ReturnType<typeof useStockFilters>;
  options: ReturnFiltersDto | undefined;
  partyLabel: 'customers' | 'vendors';
  /** Which order number the search finds on this view. */
  order: 'PO' | 'SO';
  children: ReactNode;
}) {
  const { filters: f, set } = state;
  const pick = (label: string, value: string | undefined, items: { id: string; name: string }[], key: 'partyId' | 'projectId' | 'variantId') => (
    <select aria-label={label} className={sel} value={value ?? ''} onChange={(e) => set({ [key]: e.target.value || undefined })}>
      <option value="">{label}</option>
      {items.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap [&>select]:min-w-0 [&>select]:lg:w-0 [&>select]:lg:flex-1">
      <div className="relative w-48 shrink-0">
        <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
        <Input aria-label="Search" placeholder={`Search ${order}, name, product`} className="bg-card pl-8" value={state.text} onChange={(e) => state.setText(e.target.value)} />
      </div>
      {children}
      {pick(`All ${partyLabel}`, f.partyId, options?.parties ?? [], 'partyId')}
      {pick('All projects', f.projectId, options?.projects ?? [], 'projectId')}
      {pick('All products', f.variantId, options?.products ?? [], 'variantId')}
      <DateRangePicker
        value={f.from && f.to ? { from: f.from, to: f.to } : null}
        onChange={(r) => set({ from: r.from, to: r.to })}
      />
      {f.from && (
        <Button variant="ghost" size="sm" aria-label="Clear dates" onClick={() => set({ from: undefined, to: undefined })}>
          <X />
        </Button>
      )}
    </div>
  );
}
