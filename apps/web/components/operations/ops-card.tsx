import type { OpsCardDto } from '@vastu/contracts';
import { CalendarClock, MessageSquareWarning, User } from 'lucide-react';
import Link from 'next/link';
import { OPS_STAGE_LABEL, shortDate } from '@/lib/operations';
import { cn } from '@/lib/utils';
import { HealthChip } from './health-chip';

/** One job: where it is, who has it, when it is due, and whether it is slipping. */
export function OpsCard({ card, showStage = true }: { card: OpsCardDto; showStage?: boolean }) {
  return (
    <Link
      href={`/operations/${card.projectId}`}
      className={cn(
        'bg-card shadow-card focus-visible:ring-ring block space-y-2 rounded-xl border p-3 outline-none hover:border-primary/40 focus-visible:ring-2',
        card.health === 'LATE' && 'border-danger/40',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{card.projectName}</p>
          <p className="text-muted-foreground truncate text-xs">{card.customerName}</p>
        </div>
        <HealthChip health={card.health} slips={card.slips} />
      </div>
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {showStage && card.currentStage && (
          <span className="text-foreground font-medium">{OPS_STAGE_LABEL[card.currentStage]}</span>
        )}
        <span className="inline-flex items-center gap-1">
          <CalendarClock className="size-3.5" aria-hidden />
          {card.forecastOn ? shortDate(card.forecastOn) : 'No date yet'}
        </span>
        <span className="inline-flex items-center gap-1">
          <User className="size-3.5" aria-hidden />
          {card.owner?.name ?? 'Unassigned'}
        </span>
        {card.openRequirements > 0 && (
          <span className="text-warning inline-flex items-center gap-1">
            <MessageSquareWarning className="size-3.5" aria-hidden />
            {card.openRequirements} open
          </span>
        )}
      </div>
      {card.itemsTotal > 0 && (
        <div className="flex items-center gap-2">
          <div
            className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={card.itemsTotal}
            aria-valuenow={card.itemsDone}
            aria-label="Steps done"
          >
            <div
              className="bg-primary h-full rounded-full"
              style={{ width: `${(card.itemsDone / card.itemsTotal) * 100}%` }}
            />
          </div>
          <span className="text-muted-foreground tabular text-xs">
            {card.itemsDone}/{card.itemsTotal}
          </span>
        </div>
      )}
    </Link>
  );
}
