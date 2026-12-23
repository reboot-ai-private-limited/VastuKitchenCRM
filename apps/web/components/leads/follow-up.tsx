import type { LeadDto } from '@vastu/contracts';
import { CalendarClock } from 'lucide-react';
import { formatDate } from '@/lib/format';
import { followUpDue, followUpOf } from '@/lib/leads';
import { cn } from '@/lib/utils';

const TONE = {
  overdue: 'text-danger font-semibold',
  today: 'text-warning font-semibold',
  later: 'text-muted-foreground',
};

/** The next follow-up date: red when overdue, orange today. With `onEdit`, click to set or move it. */
export function FollowUpCell({ lead, onEdit }: { lead: LeadDto; onEdit?: () => void }) {
  const at = followUpOf(lead);
  const due = at ? followUpDue(at) : null;
  const content = at ? (
    <span className={cn('inline-flex items-center gap-1', TONE[due!])}>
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
      className="hover:bg-muted focus-visible:ring-ring rounded-md px-1.5 py-1 text-sm outline-none focus-visible:ring-2"
    >
      {content}
    </button>
  );
}
