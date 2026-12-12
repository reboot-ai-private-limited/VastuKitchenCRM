'use client';

import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto, PayslipDayRowDto, PayslipDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useRefreshPerson, useSetPayslipDays } from '@/lib/api/hr-payroll';
import { formatDate } from '@/lib/format';
import { STATUS_CHOICES, STATUS_LABEL, toOverrides, totalsOf, viewRow, type DayEdit, type DayEdits, type DayStatus } from '@/lib/hr-day-table';
import { hm, parseHours, rupeesOf } from '@/lib/hr-salary';

const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const hoursText = (minutes: number) => String(+(minutes / 60).toFixed(2));
const paidText = (r: PayslipDayRowDto) => (r.status === 'FUTURE' ? '–' : r.lop === 0 ? 'Paid' : r.paid === 0 ? 'LOP' : `½ paid, ½ LOP`);

/**
 * The month day by day: status, in, out, worked hours, overtime and whether the day is paid.
 * Every cell can be changed by hand; changed days are marked "edited", the totals follow, and Save
 * lets payroll work the payslip out again from the table. A finalized payslip is read-only.
 */
export function DayTableSection({ run, p, canEdit }: { run: PayrollRunDetailDto; p: PayslipDto; canEdit: boolean }) {
  const o = p.overtime;
  const save = useSetPayslipDays(run.id, p.userId);
  const [edits, setEdits] = useState<DayEdits>({});
  const std = useMemo(
    () => ({ standardMinutes: o?.standardMinutes ?? 480, graceMinutes: o?.graceMinutes, stepMinutes: o?.stepMinutes }),
    [o?.standardMinutes, o?.graceMinutes, o?.stepMinutes],
  );
  const rows = useMemo(() => p.dayRows.map((r) => viewRow(r, edits[r.date], std)), [p.dayRows, edits, std]);
  const changed = Object.keys(edits).length > 0;
  const editable = canEdit && run.status === 'DRAFT';

  if (p.dayRows.length === 0) return <NoDays run={run} p={p} editable={editable} />;

  const rule = { allowed: o?.allowed ?? false, ratePerHour: o?.ratePerHour ?? 0, multiplier: o?.multipliers?.WORKING_DAY ?? 1 };
  const t = totalsOf(rows, rule);
  const set = (date: string, patch: DayEdit) =>
    setEdits((e) => {
      const cur = e[date];
      return { ...e, [date]: { ...(cur && cur !== 'RESET' ? cur : {}), ...patch } };
    });
  const reset = (r: PayslipDayRowDto) =>
    setEdits((e) => {
      const next = { ...e };
      if (r.edited) next[r.date] = 'RESET';
      else delete next[r.date];
      return next;
    });

  function submit() {
    save.mutate(
      { overrides: toOverrides(p.dayRows, edits, std) },
      {
        onSuccess: () => {
          toast.success('Days saved; the payslip is worked out again');
          setEdits({});
        },
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Days of the month">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Days of the month</h3>
        {o && <Badge variant={o.allowed ? 'default' : 'outline'}>{o.allowed ? 'Overtime paid' : 'Overtime off'}</Badge>}
      </div>
      {o && <p className="text-muted-foreground text-xs">{o.ruleSummary}</p>}
      <div className="max-h-[26rem] overflow-auto rounded-md border">
        <table className="w-full min-w-[48rem] text-xs">
          <thead className="bg-muted text-muted-foreground sticky top-0 text-left">
            <tr>
              <th className="px-2 py-1.5 font-medium">Date</th>
              <th className="px-2 py-1.5 font-medium">Status</th>
              <th className="px-2 py-1.5 font-medium">In</th>
              <th className="px-2 py-1.5 font-medium">Out</th>
              <th className="px-2 py-1.5 font-medium">Worked</th>
              <th className="px-2 py-1.5 font-medium">Overtime (h)</th>
              <th className="px-2 py-1.5 font-medium">Pay</th>
              <th className="px-2 py-1.5 font-medium">Note</th>
              <th className="px-2 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date} className={r.edited ? 'bg-warning-soft/40 border-t' : 'border-t'}>
                <td className="px-2 py-1 whitespace-nowrap">
                  {dayLabel(r.date)}
                  {r.edited && (
                    <Badge variant="secondary" className="ml-1.5">
                      edited
                    </Badge>
                  )}
                </td>
                <td className="px-2 py-1">
                  {editable ? (
                    <Select value={r.status === 'FUTURE' ? 'PRESENT' : r.status} onValueChange={(v) => set(r.date, { status: v as DayStatus })}>
                      <SelectTrigger aria-label={`Status on ${r.date}`} className="h-7 w-[7.5rem] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_CHOICES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {STATUS_LABEL[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    STATUS_LABEL[r.status]
                  )}
                </td>
                <td className="px-2 py-1">
                  {editable ? (
                    <Input
                      type="time"
                      aria-label={`In on ${r.date}`}
                      className="h-7 w-[6.5rem] text-xs"
                      value={r.inTime ?? ''}
                      onChange={(e) => set(r.date, { inTime: e.target.value || null, ...(e.target.value && (r.status === 'ABSENT' || r.status === 'FUTURE') ? { status: 'PRESENT' as const } : {}) })}
                    />
                  ) : (
                    (r.inTime ?? '–')
                  )}
                </td>
                <td className="px-2 py-1">
                  {editable ? (
                    <Input type="time" aria-label={`Out on ${r.date}`} className="h-7 w-[6.5rem] text-xs" value={r.outTime ?? ''} onChange={(e) => set(r.date, { outTime: e.target.value || null })} />
                  ) : (
                    (r.outTime ?? '–')
                  )}
                </td>
                <td className="tabular px-2 py-1 whitespace-nowrap">{r.workedMinutes === null ? '–' : hm(r.workedMinutes)}</td>
                <td className="px-2 py-1">
                  {editable ? (
                    <OvertimeCell key={`${r.date}-${r.overtimeMinutes}`} date={r.date} minutes={r.overtimeMinutes} onCommit={(m) => set(r.date, { overtimeMinutes: m })} />
                  ) : (
                    <span className="tabular">{r.overtimeMinutes ? hoursText(r.overtimeMinutes) : '–'}</span>
                  )}
                </td>
                <td className="px-2 py-1 whitespace-nowrap">{paidText(r)}</td>
                <td className="text-muted-foreground px-2 py-1">
                  {r.edited && r.original ? `was ${STATUS_LABEL[r.original.status]}${r.original.inTime ? ` ${r.original.inTime}–${r.original.outTime ?? '?'}` : ''}${r.original.overtimeMinutes ? `, OT ${hoursText(r.original.overtimeMinutes)}h` : ''}` : r.reason}
                </td>
                <td className="px-1 py-1">
                  {editable && (r.edited || edits[r.date]) && (
                    <Button type="button" variant="ghost" size="icon" className="size-6" aria-label={`Undo ${r.date}`} onClick={() => reset(p.dayRows.find((x) => x.date === r.date)!)}>
                      <RotateCcw className="size-3.5" />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <Total label="Paid days" value={+t.paidDays.toFixed(1)} />
        <Total label="Loss of pay days" value={+t.lopDays.toFixed(1)} />
        <Total label="Overtime hours" value={hm(t.overtimeMinutes)} />
        <Total label="Overtime pay" value={changed ? `${rupeesOf(t.overtimePay)} (to save)` : rupeesOf(o?.amount ?? t.overtimePay)} />
      </dl>
      {o && o.ratePerHour > 0 && (
        <p className="text-muted-foreground text-xs">
          {rupeesOf(o.ratePerHour)} an hour{o.multipliers ? ` × ${+o.multipliers.WORKING_DAY.toFixed(2)}` : ''}. A figure typed in the overtime box is paid even when overtime is off for the company.
        </p>
      )}
      {o && o.ratePerHour === 0 && o.ruleSummary.includes('not paid for this person') && <p className="text-muted-foreground text-xs">{o.ruleSummary}</p>}
      {editable && (
        <div className="flex gap-2">
          <Button size="sm" disabled={!changed || save.isPending} onClick={submit}>
            {save.isPending ? 'Saving…' : 'Save days'}
          </Button>
          {changed && (
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setEdits({})}>
              Discard changes
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function Total({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular font-semibold">{value}</dd>
    </div>
  );
}

/** Hours typed as text ("2", "2.5", "2:30"); the figure is kept when the box is left. */
function OvertimeCell({ date, minutes, onCommit }: { date: string; minutes: number; onCommit: (m: number) => void }) {
  const [text, setText] = useState(minutes ? hoursText(minutes) : '');
  const bad = parseHours(text) === null;
  return (
    <Input
      aria-label={`Overtime hours on ${date}`}
      aria-invalid={bad}
      inputMode="decimal"
      className="tabular h-7 w-16 text-xs"
      placeholder="0"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const m = parseHours(text);
        if (m !== null && m !== minutes) onCommit(m);
        else if (m === null) setText(minutes ? hoursText(minutes) : '');
      }}
    />
  );
}

/** A payslip finalized before the day table existed: the overtime it was paid, as it was. */
function LegacyOvertime({ p }: { p: PayslipDto }) {
  const o = p.overtime;
  if (!o) return null;
  const paid = o.effective.WORKING_DAY + o.effective.WEEKLY_OFF + o.effective.HOLIDAY;
  const system = o.system.WORKING_DAY + o.system.WEEKLY_OFF + o.system.HOLIDAY;
  if (!o.allowed && system === 0 && !o.hr && o.amount === 0) return null;
  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Overtime">
      <h3 className="font-semibold">Overtime</h3>
      <p className="text-muted-foreground text-xs">{o.ruleSummary}</p>
      <p>
        Paid: <span className="tabular font-semibold">{rupeesOf(o.amount)}</span>
        <span className="text-muted-foreground text-xs">
          {' '}
          · {hm(paid)} at {rupeesOf(o.ratePerHour)} an hour{o.multipliers ? ' × the multiplier' : ''}
        </span>
      </p>
      {o.hr && (
        <p className="text-xs">
          Set by {o.hr.byName ?? 'HR'} on {formatDate(o.hr.at)}
          {o.hr.note && `: ${o.hr.note}`}
        </p>
      )}
    </section>
  );
}

/** No day rows on this payslip: say so, and let HR load them (drafts) rather than hide the table. */
function NoDays({ run, p, editable }: { run: PayrollRunDetailDto; p: PayslipDto; editable: boolean }) {
  const refresh = useRefreshPerson(run.id);
  return (
    <>
      <section className="space-y-2 rounded-lg border border-dashed p-4 text-sm" aria-label="Days of the month">
        <h3 className="font-semibold">Days of the month</h3>
        <p className="text-muted-foreground text-xs">
          {editable
            ? 'The days of this month were not saved on this payslip.'
            : 'The days of this month were not kept on this payslip, which was finalized before they were.'}
        </p>
        {editable && (
          <Button
            size="sm"
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(p.userId, {
                onSuccess: () => toast.success('Days loaded from attendance'),
                onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
              })
            }
          >
            {refresh.isPending ? 'Loading…' : 'Load days from attendance'}
          </Button>
        )}
      </section>
      <LegacyOvertime p={p} />
    </>
  );
}
