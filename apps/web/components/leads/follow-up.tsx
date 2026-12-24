import type { LeadDto } from '@vastu/contracts';
import { CalendarClock } from 'lucide-react';
import { formatDate } from '@/lib/format';
import { followUpDue, followUpOf } from '@/lib/leads';
import { cn } from '@/lib/utils';

const TAG = {
  overdue: 'bg-danger/10',
  today: 'bg-warning/10',
  later: 'bg-secondary',
};

const TONE = {
  overdue: 'text-danger font-semibold',
  today: 'text-warning font-semibold',
  later: 'text-muted-foreground',
};

/** The next follow-up date: red when overdue, orange today. With `onEdit`, click to set or move it; `tag` makes it a small pill. */
export function FollowUpCell({ lead, onEdit, tag }: { lead: LeadDto; onEdit?: () => void; tag?: boolean }) {
  const at = followUpOf(lead);
  const due = at ? followUpDue(at) : null;
  const content = at ? (
    <span className={cn('inline-flex items-center gap-1', TONE[due!], tag && ['rounded-full px-2 py-0.5 text-xs', TAG[due!]])}>
      <CalendarClock className="size-3.5" aria-hidden />
      {formatDate(at)}
    </span>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
  if (!onEdit) return content;
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={at ? `Reschedule follow-up for ${lead.name}` : `Set follow-up for ${lead.name}`}
      className={cn(
        'focus-visible:ring-ring outline-none focus-visible:ring-2',
        tag ? 'rounded-full hover:opacity-75' : 'hover:bg-muted rounded-md px-1.5 py-1 text-sm',
      )}
    >
      {content}
    </button>
  );
}
