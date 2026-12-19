'use client';

import type { CatalogVariantDto } from '@vastu/contracts';
import { ChevronsUpDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDebounced } from '@/hooks/use-debounced';
import { useCatalogVariants } from '@/lib/api/inventory';
import { formatQty } from '@/lib/stocks';

/** Search products by name or code and pick one variant. Shows how many are on hand. */
export function VariantPicker({
  label,
  value,
  onPick,
  disabled,
  locationId,
  placeholder = 'Pick a product',
}: {
  label: string;
  value: string;
  onPick: (v: CatalogVariantDto) => void;
  disabled?: boolean;
  /** Offer only products with free stock in this location (a move's "From"). */
  locationId?: string;
  placeholder?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 200);
  const catalog = useCatalogVariants(query, open, locationId);
  const items = catalog.data ?? [];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          disabled={disabled}
          title={value || undefined}
          className="border-input bg-background flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border px-3 text-left text-sm disabled:opacity-50"
        >
          <span className={value ? 'truncate' : 'text-muted-foreground truncate'}>{value || placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(28rem,90vw)] p-2" align="start">
        <Input autoFocus aria-label="Search products" placeholder="Search name or code" value={text} onChange={(e) => setText(e.target.value)} />
        <ul id={listId} role="listbox" className="mt-2 max-h-64 overflow-y-auto">
          {items.length === 0 && (
            <li className="text-muted-foreground px-2 py-3 text-center text-sm">
              {catalog.isPending ? 'Searching…' : locationId ? 'Nothing with free stock here' : 'No product found'}
            </li>
          )}
          {items.map((i) => (
            <li key={i.variantId} role="option" aria-selected={false}>
              <button
                type="button"
                className="hover:bg-accent flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm"
                onClick={() => {
                  onPick(i);
                  setOpen(false);
                  setText('');
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate">{i.label}</span>
                  <span className="text-muted-foreground text-xs">{i.code}</span>
                </span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                  {i.atLocation != null
                    ? `${formatQty(i.atLocation)} ${i.unit ?? ''} here`
                    : `${formatQty(i.free)} free · ${formatQty(i.onHand)} ${i.unit}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
