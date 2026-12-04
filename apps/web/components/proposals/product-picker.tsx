'use client';

import type { CatalogItemDto } from '@vastu/contracts';
import { Check, ChevronsUpDown, PackageSearch, PencilLine } from 'lucide-react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDebounced } from '@/hooks/use-debounced';
import { useCatalog } from '@/lib/api/proposals';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Search the product list (stock items) or type your own item. Picking a product fills the name,
 * unit and rate; a product with no rate leaves it for the seller to enter.
 */
export function ProductPicker({
  value,
  onPick,
  onCustom,
  disabled,
  label,
}: {
  value: string;
  onPick: (item: CatalogItemDto) => void;
  onCustom: (text: string) => void;
  disabled?: boolean;
  label: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 200);
  const catalog = useCatalog(query, open);
  const items = catalog.data ?? [];
  const exact = items.some((i) => i.name.toLowerCase() === text.trim().toLowerCase());

  function choose(fn: () => void) {
    fn();
    setOpen(false);
    setText('');
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={label}
          disabled={disabled}
          className={cn(
            'border-input bg-background focus-visible:ring-ring flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 text-left text-sm outline-none focus-visible:ring-2 disabled:opacity-60',
            !value && 'text-muted-foreground',
          )}
        >
          <span className="truncate">{value || 'Search a product or type an item…'}</span>
          <ChevronsUpDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        <div className="border-b p-2">
          <Input
            autoFocus
            aria-label="Search products"
            placeholder="Search products…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && text.trim()) {
                e.preventDefault();
                const first = items[0];
                choose(() => (first && !exact ? onPick(first) : onCustom(text.trim())));
              }
            }}
          />
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-label="Products"
          className="max-h-64 overflow-y-auto p-1"
        >
          {catalog.isPending ? (
            <li className="text-muted-foreground p-3 text-sm">Searching…</li>
          ) : items.length === 0 ? (
            <li className="text-muted-foreground flex items-center gap-2 p-3 text-sm">
              <PackageSearch className="size-4" aria-hidden /> No product found
            </li>
          ) : (
            items.map((i) => (
              <li key={i.id} role="option" aria-selected={i.name === value}>
                <button
                  type="button"
                  className="hover:bg-secondary focus-visible:bg-secondary flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm outline-none"
                  onClick={() => choose(() => onPick(i))}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {i.name === value ? (
                      <Check className="text-primary size-4 shrink-0" aria-hidden />
                    ) : (
                      <span className="size-4 shrink-0" />
                    )}
                    <span className="truncate">{i.name}</span>
                  </span>
                  <span className="text-muted-foreground tabular shrink-0 text-xs">
                    {i.rate !== null ? `${formatINR(i.rate)} / ${i.unit}` : i.unit}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
        {text.trim() && !exact && (
          <button
            type="button"
            className="text-primary hover:bg-secondary flex w-full items-center gap-2 border-t px-3 py-2.5 text-left text-sm font-medium"
            onClick={() => choose(() => onCustom(text.trim()))}
          >
            <PencilLine className="size-4" aria-hidden /> Use “{text.trim()}” as a custom item
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
