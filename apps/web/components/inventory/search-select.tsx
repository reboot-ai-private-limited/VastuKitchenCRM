'use client';

import { ChevronsUpDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface SearchOption {
  id: string;
  label: string;
  hint?: string | undefined;
}

/** A dropdown with a search box. The caller does the searching and passes what matched. */
export function SearchSelect({
  id,
  value,
  placeholder,
  search,
  onSearch,
  options,
  loading,
  onPick,
  onOpenChange,
}: {
  id?: string;
  value: string;
  placeholder: string;
  search: string;
  onSearch: (s: string) => void;
  options: SearchOption[];
  loading?: boolean;
  onPick: (o: SearchOption) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const change = (o: boolean) => {
    setOpen(o);
    onOpenChange?.(o);
  };
  return (
    // Modal, so it scrolls and takes focus inside a dialog.
    <Popover open={open} onOpenChange={change} modal>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          className="border-input bg-background flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 text-left text-sm"
        >
          <span className={value ? 'truncate' : 'text-muted-foreground truncate'}>{value || placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(28rem,90vw)] p-2" align="start">
        <Input autoFocus aria-label="Search" placeholder="Type to search" value={search} onChange={(e) => onSearch(e.target.value)} />
        <ul id={listId} role="listbox" className="mt-2 max-h-64 overflow-y-auto">
          {options.length === 0 && (
            <li className="text-muted-foreground px-2 py-3 text-center text-sm">{loading ? 'Searching…' : 'Nothing found'}</li>
          )}
          {options.map((o) => (
            <li key={o.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="hover:bg-accent w-full rounded px-2 py-1.5 text-left text-sm"
                onClick={() => {
                  onPick(o);
                  onSearch('');
                  change(false);
                }}
              >
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="text-muted-foreground block truncate text-xs">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
