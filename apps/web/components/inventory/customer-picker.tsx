'use client';

import type { CustomerDto } from '@vastu/contracts';
import { ChevronsUpDown, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { AddCustomerDialog } from '@/components/customers/add-customer-dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDebounced } from '@/hooks/use-debounced';
import { useCanEdit } from '@/lib/api/access';
import { useCustomers } from '@/lib/api/customers';

/** Search our customers by name or phone and pick one, or add a new one and pick them. */
export function CustomerPicker({
  id,
  value,
  onPick,
  disabled,
  invalid,
}: {
  id?: string;
  value: string;
  onPick: (c: CustomerDto) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 200);
  const customers = useCustomers(query, 1, open);
  const items = customers.data?.items ?? [];
  const mayAdd = useCanEdit('customers');
  const [adding, setAdding] = useState(false);
  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className="border-input bg-background aria-invalid:border-destructive flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 text-left text-sm disabled:opacity-60"
        >
          <span className={value ? 'truncate' : 'text-muted-foreground truncate'}>{value || 'Pick a customer'}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(26rem,90vw)] p-2" align="start">
        <Input autoFocus aria-label="Search customers" placeholder="Search name or phone" value={text} onChange={(e) => setText(e.target.value)} />
        <ul id={listId} role="listbox" className="mt-2 max-h-64 overflow-y-auto">
          {items.length === 0 && (
            <li className="text-muted-foreground px-2 py-3 text-center text-sm">{customers.isPending ? 'Searching…' : 'No customer found'}</li>
          )}
          {items.map((c) => (
            <li key={c.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="hover:bg-accent flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm"
                onClick={() => {
                  onPick(c);
                  setOpen(false);
                  setText('');
                }}
              >
                <span className="min-w-0 truncate">{c.name}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{c.phone}</span>
              </button>
            </li>
          ))}
        </ul>
        {mayAdd && (
          <button
            type="button"
            className="hover:bg-accent text-primary mt-1 flex w-full items-center gap-2 rounded border-t px-2 py-2 text-left text-sm font-medium"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> Add new customer
          </button>
        )}
      </PopoverContent>
    </Popover>
    {adding && <AddCustomerDialog open onOpenChange={setAdding} onAdded={onPick} />}
    </>
  );
}
