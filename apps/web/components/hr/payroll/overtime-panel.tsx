'use client';

import { OvertimeHistory } from '../overtime/overtime-history';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto, PayslipDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api/client';
import { useSetOvertimePlan } from '@/lib/api/hr-payroll';
import { hm, rupeesOf } from '@/lib/hr-salary';

const sum = (m: { WORKING_DAY: number; WEEKLY_OFF: number; HOLIDAY: number }) =>
  m.WORKING_DAY + m.WEEKLY_OFF + m.HOLIDAY;
const hoursText = (minutes: number) => String(+(minutes / 60).toFixed(2));
/** Hours typed in the box to minutes in 15 minute steps, kept between 0 and max. */
const toMinutes = (text: string, max: number) => {
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n * 4) * 15);
};

/** Draft payslip: how much of the overtime is paid now, held back as due, and how much of the earlier dues is paid now. */
export function OvertimePanel({
  run,
  p,
  canEdit,
}: {
  run: PayrollRunDetailDto;
  p: PayslipDto;
  canEdit: boolean;
}) {
  const o = p.overtime;
  const save = useSetOvertimePlan(run.id, p.userId);
  const paidMin = o ? sum(o.effective) : 0;
  const carryMin = o?.carry?.minutes ?? 0;
  const dueBeforeMin = o?.dueBefore?.minutes ?? 0;
  const duePaidMin = o?.duePaid?.minutes ?? 0;
  const [hold, setHold] = useState(hoursText(carryMin));
  const [payDue, setPayDue] = useState(hoursText(duePaidMin));
  if (!o) return null;
  const earned = sum(o.system);
  const maxHold = paidMin + carryMin;
  const dueAfter = o.dueAfter ?? { minutes: dueBeforeMin - duePaidMin + carryMin, amount: 0 };
  if (!o.allowed && o.amount === 0 && dueBeforeMin === 0 && carryMin === 0) return null;
  const editable =
    canEdit && run.status === 'DRAFT' && (o.allowed || o.amount > 0 || dueBeforeMin > 0);
  const holdMin = toMinutes(hold, maxHold);
  const payDueMin = toMinutes(payDue, dueBeforeMin);
  const unchanged = holdMin === carryMin && payDueMin === duePaidMin;

  function submit(carryMinutes: number, payDueMinutes: number) {
    save.mutate(
      { carryMinutes, payDueMinutes },
      {
        onSuccess: () => toast.success('Overtime saved; the payslip is worked out again'),
        onError: (e) =>
          toast.error(
            e instanceof ApiError ? e.message : 'Something went wrong. Please try again.',
          ),
      },
    );
  }
  const row = (label: string, m: number, amount?: number) => (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular font-semibold">
        {hm(m)}
        {amount !== undefined && (
          <span className="text-muted-foreground font-normal"> · {rupeesOf(amount)}</span>
        )}
      </dd>
    </div>
  );

  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Overtime">
      <h3 className="font-semibold">Overtime</h3>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        {row('Earned this month', earned)}
        {row('Paid now', paidMin, o.amount)}
        {row('Held back (due)', carryMin, o.carry?.amount ?? 0)}
        {row('Due from earlier months', dueBeforeMin, o.dueBefore?.amount ?? 0)}
        {row('Paid from earlier dues now', duePaidMin, o.duePaid?.amount ?? 0)}
        {row('Still due after this payslip', dueAfter.minutes, dueAfter.amount)}
      </dl>
      {editable && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground block">Hold back (hours)</span>
              <Input
                type="number"
                min={0}
                max={maxHold / 60}
                step={0.25}
                className="tabular h-8 w-24"
                value={hold}
                onChange={(e) => setHold(e.target.value)}
              />
            </label>
            {dueBeforeMin > 0 && (
              <label className="space-y-1 text-xs">
                <span className="text-muted-foreground block">Pay earlier dues now (hours)</span>
                <Input
                  type="number"
                  min={0}
                  max={dueBeforeMin / 60}
                  step={0.25}
                  className="tabular h-8 w-24"
                  value={payDue}
                  onChange={(e) => setPayDue(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={unchanged || save.isPending}
              onClick={() => submit(holdMin, payDueMin)}
            >
              {save.isPending ? 'Saving…' : 'Save overtime'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                setHold('0');
                submit(0, payDueMin);
              }}
            >
              Pay all
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                setHold(hoursText(maxHold));
                submit(maxHold, payDueMin);
              }}
            >
              Hold all back
            </Button>
            {dueBeforeMin > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  setPayDue(hoursText(dueBeforeMin));
                  submit(holdMin, dueBeforeMin);
                }}
              >
                Pay all dues
              </Button>
            )}
          </div>
        </div>
      )}
      <details className="border-t pt-2">
        <summary className="text-muted-foreground cursor-pointer text-xs font-medium">Overtime history</summary>
        <OvertimeHistory userId={p.userId} className="pt-2" />
      </details>
    </section>
  );
}
