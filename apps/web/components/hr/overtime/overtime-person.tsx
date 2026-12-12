'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyOvertime, usePersonLedger } from '@/lib/api/hr-attendance';
import { calendarCells, currentMonth, monthLabel } from '@/lib/hr';
import { formatDay } from '@/lib/format';
import { hm, rupeesOf } from '@/lib/hr-salary';
import { cn } from '@/lib/utils';
import { MonthStepper } from '../month-stepper';
import { ledgerOfDay } from '../edit-day-dialog';
import { EditOvertimeDialog } from './edit-overtime-dialog';
import { OvertimeHistory } from './overtime-history';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const KIND = { WORKING_DAY: 'working day', WEEKLY_OFF: 'weekly off', HOLIDAY: 'holiday' } as const;

/**
 * One person's overtime for a month as a calendar: the hours each day, what payroll paid and what is due.
 * A day opens the same editor as Attendance, so overtime can be added or removed here too.
 */
export function OvertimePerson({ userId }: { userId: string }) {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get('month') ?? currentMonth());
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const ot = useMyOvertime(userId, month);
  const ledger = usePersonLedger(userId, month);
  const o = ot.data;
  const p = o?.payout;
  const byDate = new Map((o?.days ?? []).map((d) => [d.date, d]));
  const days = ledger.data?.days ?? [];
  const cells = calendarCells(days.map((d) => ({ date: d.date }) as never)) as Array<{ date: string } | null>;
  const day = days.find((d) => d.date === picked) ?? null;
  const dayOt = picked ? byDate.get(picked) : undefined;
  const dueNow = (p?.dueMinutes ?? 0) + Math.max(0, (p?.previousDueMinutes ?? 0) - (p?.duePaidMinutes ?? 0));
  const dueNowAmount = (p?.dueAmount ?? 0) + Math.max(0, (p?.previousDueAmount ?? 0) - (p?.duePaidAmount ?? 0));

  return (
    <PageBody>
      <div>
        <Link href="/hr/overtime" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs">
          <ArrowLeft className="size-3.5" aria-hidden /> Overtime
        </Link>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{ledger.data?.name ?? 'Overtime'}</h1>
            <p className="text-muted-foreground text-sm">{monthLabel(month)}</p>
          </div>
          <MonthStepper month={month} onChange={(m) => { setMonth(m); setPicked(null); }} />
        </div>
      </div>

      {ot.isError ? (
        <ErrorState error={ot.error} onRetry={() => ot.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Over hours" value={hm(o?.totalMinutes ?? 0)} loading={ot.isPending} />
            <StatCard label="Paid" value={p && p.status !== 'NOT_RUN' ? `${hm(p.paidMinutes)} · ${rupeesOf(p.paidAmount)}` : 'Not in payroll yet'} loading={ot.isPending} />
            <StatCard label="Due" value={`${hm(dueNow)} · ${rupeesOf(dueNowAmount)}`} loading={ot.isPending} />
            <StatCard label="Due from earlier months" value={p && p.previousDueMinutes > 0 ? `${hm(p.previousDueMinutes)} · ${rupeesOf(p.previousDueAmount)}` : '—'} loading={ot.isPending} />
          </div>
          {o && <p className="text-muted-foreground text-xs">{o.ruleSummary}</p>}

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="bg-card shadow-card rounded-xl border p-4">
              {ledger.isPending || ot.isPending ? (
                <Skeleton className="h-80 w-full" />
              ) : (
                <div className="grid grid-cols-7 gap-1 text-center text-xs">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="text-muted-foreground py-1 font-semibold">{w}</div>
                  ))}
                  {cells.map((c, i) => {
                    if (!c) return <div key={`pad${i}`} />;
                    const d = byDate.get(c.date);
                    const l = days.find((x) => x.date === c.date);
                    return (
                      <button
                        key={c.date}
                        type="button"
                        aria-pressed={c.date === picked}
                        onClick={() => setPicked(c.date)}
                        className={cn(
                          'focus-visible:ring-ring flex aspect-square flex-col items-center justify-center rounded-lg border text-sm outline-none focus-visible:ring-2',
                          d && d.minutes > 0 ? 'bg-success-soft text-success border-transparent font-semibold' : 'bg-muted/30 text-muted-foreground border-transparent',
                          l?.status === 'ABSENT' && 'bg-danger-soft/50',
                          c.date === picked && 'outline-primary outline-2 outline-offset-1',
                        )}
                      >
                        <span className="tabular">{Number(c.date.slice(8))}</span>
                        <span className="tabular text-[10px] leading-none">{d && d.minutes > 0 ? hm(d.minutes) : ''}</span>
                        {l?.edited && <span className="text-[9px] leading-none">edited</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <aside className="bg-card shadow-card space-y-3 rounded-xl border p-4 text-sm" aria-live="polite">
              {picked && day ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">{formatDay(picked)}</h2>
                    {dayOt?.set ? <Badge variant="outline">Set by HR</Badge> : null}
                  </div>
                  <dl className="space-y-1.5">
                    <Row label="Status">{day.status.replace('_', ' ').toLowerCase()}</Row>
                    <Row label="In / out">{day.inTime ?? '—'} / {day.outTime ?? '—'}</Row>
                    <Row label="Worked">{day.workedMinutes ? hm(day.workedMinutes) : '—'}</Row>
                    <Row label="Overtime">{dayOt && dayOt.minutes > 0 ? `${hm(dayOt.minutes)} (${KIND[dayOt.kind]})` : '—'}</Row>
                    {dayOt && !dayOt.set && (dayOt.rawMinutes ?? 0) > 0 && dayOt.rawMinutes !== dayOt.minutes && (
                      <Row label="Over the day">{hm(dayOt.rawMinutes ?? 0)}{dayOt.minutes === 0 ? ' (inside the grace)' : ''}</Row>
                    )}
                  </dl>
                  {p?.status === 'FINALIZED' ? (
                    <p className="text-muted-foreground text-xs">This month&apos;s payroll is final, so its days cannot change.</p>
                  ) : (
                    picked <= currentDate() && (
                      <Button size="sm" onClick={() => setEditing(true)}>
                        Edit overtime…
                      </Button>
                    )
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">Pick a day to see or change its overtime.</p>
              )}
              {o && o.days.length > 0 && (
                <ul className="text-muted-foreground space-y-0.5 border-t pt-3 text-xs">
                  {o.days.filter((d) => d.minutes > 0).map((d) => (
                    <li key={d.date}>{formatDay(d.date)}: {hm(d.minutes)} ({KIND[d.kind]})</li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </>
      )}
      <div className="bg-card shadow-card rounded-xl border p-4">
        <OvertimeHistory userId={userId} />
      </div>
      {editing && picked && day && (
        <EditOvertimeDialog
          key={picked}
          userId={userId}
          name={ledger.data?.name ?? ''}
          date={picked}
          month={month}
          ledger={ledgerOfDay(day)}
          onClose={() => setEditing(false)}
        />
      )}
    </PageBody>
  );
}

const currentDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="tabular text-right capitalize">{children}</dd>
  </div>
);
