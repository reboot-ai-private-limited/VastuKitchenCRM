'use client';

import { LEAD_PRIORITIES, type LeadPriority } from '@vastu/contracts';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PRIORITY_LABEL } from '@/lib/leads';
import { cn } from '@/lib/utils';

const TONE: Record<LeadPriority, string> = {
  HIGH: 'bg-danger-soft text-danger',
  MEDIUM: 'bg-warning-soft text-warning',
  LOW: 'bg-neutral-soft text-neutral',
};
const NONE = '__none__';

/** Nothing at all for a lead nobody has ranked. */
export function PriorityBadge({ value }: { value: LeadPriority | null }) {
  if (!value) return null;
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold', TONE[value])}>
      {PRIORITY_LABEL[value]} priority
    </span>
  );
}

export function PrioritySelect({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id?: string;
  value: LeadPriority | null;
  onChange: (value: LeadPriority | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      value={value ?? NONE}
      onValueChange={(v) => onChange(v === NONE ? null : (v as LeadPriority))}
      disabled={disabled}
    >
      <SelectTrigger id={id} aria-label="Priority" className={cn('w-full', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No priority</SelectItem>
        {LEAD_PRIORITIES.map((p) => (
          <SelectItem key={p} value={p}>
            {PRIORITY_LABEL[p]} priority
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
