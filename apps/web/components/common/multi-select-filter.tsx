'use client';

import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/** Pick any number of values for a filter. Nothing picked means "all". */
export function MultiSelectFilter<T extends string>({
  label,
  allLabel,
  options,
  value,
  onChange,
  className,
}: {
  /** Accessible name, e.g. "Status". */
  label: string;
  /** Shown when nothing is picked, e.g. "All statuses". */
  allLabel: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: readonly T[];
  onChange: (next: T[]) => void;
  className?: string;
}) {
  const names = options.filter((o) => value.includes(o.value)).map((o) => o.label);
  const text = names.length === 0 ? allLabel : names.length === 1 ? names[0]! : `${label}: ${names.length}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={label} className={cn('justify-between font-normal', className)}>
          <span className="truncate">{text}</span>
          <ChevronDown className="size-4 opacity-60" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1">
        <ul role="listbox" aria-label={label} aria-multiselectable className="max-h-72 overflow-y-auto">
          {options.map((o) => {
            const on = value.includes(o.value);
            return (
              <li key={o.value} role="option" aria-selected={on}>
                <label className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(next) =>
                      onChange(next === true ? [...value, o.value] : value.filter((v) => v !== o.value))
                    }
                  />
                  {o.label}
                </label>
              </li>
            );
          })}
        </ul>
        {value.length > 0 && (
          <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={() => onChange([])}>
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
