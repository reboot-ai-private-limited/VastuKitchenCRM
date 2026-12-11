'use client';

import { Badge } from '@/components/ui/badge';
import { useMyOvertime } from '@/lib/api/hr-attendance';
import { formatDay } from '@/lib/format';
import { hm } from '@/lib/hr-salary';

const KIND = { WORKING_DAY: 'working day', WEEKLY_OFF: 'weekly off', HOLIDAY: 'holiday' } as const;

/** "Overtime this month" for my own attendance: hours from my punches, and whether the company pays them. */
export function MyOvertime({ userId, month }: { userId: string; month: string }) {
  const q = useMyOvertime(userId, month);
  const o = q.data;
  // Nothing to say: no overtime worked and none paid for them.
  if (!o || (o.totalMinutes === 0 && !o.allowed)) return null;
  return (
    <section className="space-y-1.5 border-t pt-3 text-xs" aria-label="Overtime this month">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Overtime this month</p>
        {o.allowed ? <Badge>Paid</Badge> : <Badge variant="outline">Not paid</Badge>}
      </div>
      <p className="tabular text-sm">{hm(o.totalMinutes)}</p>
      <p className="text-muted-foreground">{o.ruleSummary}</p>
      {o.days.length > 0 && (
        <ul className="text-muted-foreground space-y-0.5">
          {o.days.map((d) => (
            <li key={d.date}>
              {formatDay(d.date)}: {hm(d.minutes)} ({KIND[d.kind]})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
