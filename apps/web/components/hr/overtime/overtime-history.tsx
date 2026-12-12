'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { useOvertimeHistory } from '@/lib/api/hr-payroll';
import { formatDay } from '@/lib/format';

const DOT: Record<string, string> = {
  DAY_EDITED: 'bg-info',
  CHOICE: 'bg-warning',
  PAID: 'bg-success',
  HELD: 'bg-neutral',
  DUES_PAID: 'bg-success',
  PAYROLL: 'bg-neutral',
};

/** What happened to a person's overtime, newest first: day edits, HR's choices, what each payroll paid or held back. */
export function OvertimeHistory({ userId, month, className }: { userId: string; month?: string; className?: string }) {
  const q = useOvertimeHistory(userId);
  const events = (q.data?.events ?? []).filter((e) => !month || e.month === month);
  return (
    <section className={className} aria-label="Overtime history">
      <h2 className="mb-2 text-sm font-semibold">Overtime history</h2>
      {q.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : q.isError ? (
        <p className="text-muted-foreground text-sm">The history could not be loaded.</p>
      ) : events.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing yet{month ? ' for this month' : ''}.</p>
      ) : (
        <ol className="space-y-2 text-sm">
          {events.map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex gap-2">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[e.kind] ?? 'bg-neutral'}`} aria-hidden />
              <div className="min-w-0">
                <p className="font-medium">{e.title}</p>
                {e.detail && <p className="text-muted-foreground text-xs">{e.detail}</p>}
                <p className="text-muted-foreground text-xs">
                  {formatDay(e.at.slice(0, 10))}
                  {e.byName ? ` · ${e.byName}` : ''}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
