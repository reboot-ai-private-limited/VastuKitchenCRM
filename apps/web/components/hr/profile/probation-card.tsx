'use client';

import { CalendarClock, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useConfirmProbation, useExtendProbation, usePersonLifecycle } from '@/lib/api/hr-lifecycle';
import { businessDate, formatDay } from '@/lib/format';
import { cn } from '@/lib/utils';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** `from` plus whole months, the day clamped to the month's length (31 Jan + 1 month = 28 Feb). */
function addMonths(from: string, months: number): string {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number];
  const t = y * 12 + (m - 1) + months;
  const year = Math.floor(t / 12);
  const month = (t % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

type Mode = 'confirm' | 'extend' | 'set' | null;

/** Is the person on probation, when it ends, and what can be done about it: confirm, extend, or set one. */
export function ProbationCard({ userId, canEdit, compact = false }: { userId: string; canEdit: boolean; compact?: boolean }) {
  const q = usePersonLifecycle(userId);
  const confirm = useConfirmProbation(userId);
  const extend = useExtendProbation(userId);
  const [mode, setMode] = useState<Mode>(null);
  const [date, setDate] = useState(businessDate());
  const [note, setNote] = useState('');
  if (q.isPending) return <Skeleton className="h-20 w-full" />;
  if (q.isError) return <p className="text-danger text-sm">{message(q.error)}</p>;
  const d = q.data;
  if (d.status !== 'ACTIVE') return null; // leaving: the exit card takes over
  const today = businessDate();
  const ends = d.probationEndsOn;
  const left = ends ? daysBetween(today, ends) : null;
  const state = d.confirmedOn ? 'CONFIRMED' : ends ? (left! < 0 ? 'OVERDUE' : 'ON') : 'NONE';
  const tone = state === 'CONFIRMED' ? 'text-emerald-700 bg-emerald-50' : state === 'OVERDUE' ? 'text-red-700 bg-red-50' : state === 'ON' ? (left! <= 30 ? 'text-amber-700 bg-amber-50' : 'text-blue-700 bg-blue-50') : 'text-muted-foreground bg-muted';
  const label = state === 'CONFIRMED' ? 'Confirmed' : state === 'OVERDUE' ? 'Probation overdue' : state === 'ON' ? 'On probation' : 'No probation set';

  function open(m: Exclude<Mode, null>, to?: string) {
    setMode(m);
    setNote('');
    setDate(to ?? (m === 'confirm' ? today : ends && ends > today ? addMonths(ends, 3) : addMonths(today, 3)));
  }
  const done = (text: string) => ({
    onSuccess: () => {
      toast.success(text);
      setMode(null);
    },
    onError: (e: unknown) => toast.error(message(e)),
  });

  return (
    <section className="space-y-3 rounded-lg border p-3.5" aria-label="Probation">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', tone)}>{label}</span>
        <p className="text-sm">
          {state === 'CONFIRMED' && <>Confirmed on <b>{formatDay(d.confirmedOn!)}</b></>}
          {state === 'ON' && (
            <>
              Ends <b>{formatDay(ends!)}</b> · {left === 0 ? 'today' : `${left} day${left === 1 ? '' : 's'} left`}
            </>
          )}
          {state === 'OVERDUE' && (
            <>
              Ended <b>{formatDay(ends!)}</b> · {-left!} day{-left! === 1 ? '' : 's'} ago, not confirmed yet
            </>
          )}
          {state === 'NONE' && 'This person is not on probation.'}
        </p>
      </div>
      {!compact && d.joiningDate && state !== 'CONFIRMED' && state !== 'NONE' && (
        <p className="text-muted-foreground text-xs">Joined {formatDay(d.joiningDate)}.</p>
      )}
      {canEdit && mode === null && state !== 'CONFIRMED' && (
        <div className="flex flex-wrap gap-2">
          {state !== 'NONE' && (
            <Button size="sm" onClick={() => open('confirm')}>
              <CheckCircle2 /> Confirm {state === 'ON' ? 'now' : ''}
            </Button>
          )}
          {state !== 'NONE' ? (
            <>
              {[1, 3, 6].map((m) => (
                <Button key={m} size="sm" variant="outline" onClick={() => open('extend', addMonths(ends && ends > today ? ends : today, m))}>
                  <CalendarClock /> Extend {m} month{m === 1 ? '' : 's'}
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={() => open('extend')}>
                Pick a date
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => open('set', addMonths(d.joiningDate ?? today, 6))}>
              <CalendarClock /> Set a probation period
            </Button>
          )}
        </div>
      )}
      {mode && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'confirm') confirm.mutate({ date, note: note.trim() || null }, done('Confirmed'));
            else extend.mutate({ probationEndsOn: date, reason: note.trim() }, done(mode === 'set' ? 'Probation set' : 'Probation extended'));
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pb-date" className="text-xs">
                {mode === 'confirm' ? 'Confirmed from' : mode === 'set' ? 'Probation ends on' : 'New end of probation'}
              </Label>
              <Input id="pb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pb-note" className="text-xs">
                {mode === 'confirm' ? 'Note (optional)' : 'Why'}
              </Label>
              <Input id="pb-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} required={mode !== 'confirm'} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={confirm.isPending || extend.isPending}>
              {mode === 'confirm' ? 'Confirm' : mode === 'set' ? 'Save' : 'Extend'}
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
