'use client';

import { INDIA_STATES, stateLabel } from '@vastu/contracts';
import { X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Pick an Indian state from the one master list, shown as "West Bengal (WB)". */
export function StatePicker({
  id,
  value,
  onChange,
  exclude = [],
  placeholder = 'Choose a state',
  className,
  clearable,
}: {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  /** Codes already taken (cannot be picked again). */
  exclude?: readonly string[];
  placeholder?: string;
  className?: string;
  /** Show a "no state" choice to empty it. */
  clearable?: boolean;
}) {
  return (
    <Select
      value={value || (clearable ? '' : undefined)}
      onValueChange={(v) => onChange(v === '__none' ? '' : v)}
    >
      <SelectTrigger id={id} className={className ?? 'w-full'}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {clearable && value && <SelectItem value="__none">No state</SelectItem>}
        {INDIA_STATES.filter((s) => s.code === value || !exclude.includes(s.code)).map((s) => (
          <SelectItem key={s.code} value={s.code}>
            {s.name} ({s.code})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Several states: the picker adds one, each chosen state is a chip that can be taken off. */
export function StatesPicker({
  id,
  value,
  onChange,
  placeholder = 'Add a state',
}: {
  id?: string;
  value: string[];
  onChange: (codes: string[]) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-2">
      <StatePicker
        id={id}
        value=""
        exclude={value}
        placeholder={placeholder}
        onChange={(c) => c && onChange([...value, c])}
      />
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((c) => (
            <li
              key={c}
              className="bg-muted inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-xs"
            >
              {stateLabel(c)}
              <button
                type="button"
                aria-label={`Remove ${stateLabel(c)}`}
                className="hover:bg-background rounded-full p-0.5"
                onClick={() => onChange(value.filter((x) => x !== c))}
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
