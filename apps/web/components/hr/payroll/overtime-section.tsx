'use client';

import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto, PayslipDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useSetOvertime } from '@/lib/api/hr-payroll';
import { formatDate } from '@/lib/format';
import { hm, parseHours, rupeesOf } from '@/lib/hr-salary';

const KINDS = [
  { key: 'WORKING_DAY', label: 'Working days' },
  { key: 'WEEKLY_OFF', label: 'Weekly off' },
  { key: 'HOLIDAY', label: 'Holidays' },
] as const;
type Kind = (typeof KINDS)[number]['key'];

/**
 * Overtime on a payslip: what the punches show, what HR set, what is paid. HR can set it for
 * anyone; where the person's rule does not pay overtime a reason is needed and a warning shows.
 */
export function OvertimeSection({
  run,
  p,
  canEdit,
}: {
  run: PayrollRunDetailDto;
  p: PayslipDto;
  canEdit: boolean;
}) {
  const o = p.overtime;
  const set = useSetOvertime(run.id, p.userId);
  const [editing, setEditing] = useState(false);
  const eff = o?.effective;
  const [text, setText] = useState<Record<Kind, string>>({
    WORKING_DAY: eff ? String(+(eff.WORKING_DAY / 60).toFixed(2)) : '',
    WEEKLY_OFF: eff ? String(+(eff.WEEKLY_OFF / 60).toFixed(2)) : '',
    HOLIDAY: eff ? String(+(eff.HOLIDAY / 60).toFixed(2)) : '',
  });
  const [note, setNote] = useState(o?.hr?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  if (!o) return null;
  const systemTotal = o.system.WORKING_DAY + o.system.WEEKLY_OFF + o.system.HOLIDAY;
  const paidTotal = o.effective.WORKING_DAY + o.effective.WEEKLY_OFF + o.effective.HOLIDAY;
  if (!o.allowed && systemTotal === 0 && !o.hr && !canEdit) return null;

  function save(clear: boolean) {
    setError(null);
    const minutes = {
      WORKING_DAY: parseHours(text.WORKING_DAY),
      WEEKLY_OFF: parseHours(text.WEEKLY_OFF),
      HOLIDAY: parseHours(text.HOLIDAY),
    };
    if (!clear && Object.values(minutes).some((m) => m === null))
      return setError('Enter hours as 2, 2.5 or 2:30.');
    if (
      !clear &&
      !o!.allowed &&
      Object.values(minutes).some((m) => (m ?? 0) > 0) &&
      note.trim().length < 3
    )
      return setError('Overtime is not paid for this person. Say why you are adding it.');
    set.mutate(
      {
        minutes: {
          WORKING_DAY: minutes.WORKING_DAY ?? 0,
          WEEKLY_OFF: minutes.WEEKLY_OFF ?? 0,
          HOLIDAY: minutes.HOLIDAY ?? 0,
        },
        note: note.trim() || null,
        clear,
      },
      {
        onSuccess: () => {
          toast.success(clear ? 'Back to the punches and the rule' : 'Overtime saved');
          setEditing(false);
        },
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Overtime">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Overtime</h3>
        <div className="flex gap-1.5">
          {o.allowed ? (
            <Badge>Paid for them</Badge>
          ) : (
            <Badge variant="outline">Not paid for them</Badge>
          )}
          {o.hr && <Badge variant="secondary">Set by HR</Badge>}
        </div>
      </div>
      <p className="text-muted-foreground text-xs">{o.ruleSummary}</p>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        {KINDS.map((k) => (
          <div key={k.key}>
            <dt className="text-muted-foreground">{k.label}</dt>
            <dd className="tabular">
              {hm(o.effective[k.key])}
              {o.effective[k.key] !== o.system[k.key] && (
                <span className="text-muted-foreground"> (punches: {hm(o.system[k.key])})</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Paid: <span className="tabular font-semibold">{rupeesOf(o.amount)}</span>
        <span className="text-muted-foreground text-xs">
          {' '}
          · {hm(paidTotal)} at {rupeesOf(o.hourlyRate)} an hour × the multiplier
        </span>
      </p>
      {!o.allowed && systemTotal > 0 && !o.hr && (
        <p className="text-muted-foreground text-xs">
          The punches show {hm(systemTotal)} beyond the standard day, which is not paid under their
          rule.
        </p>
      )}
      {o.hr && (
        <p className="text-xs">
          Set by {o.hr.byName ?? 'HR'} on {formatDate(o.hr.at)}
          {o.hr.note && `: ${o.hr.note}`}
        </p>
      )}

      {canEdit && !editing && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {o.hr ? 'Change overtime' : 'Edit overtime'}
          </Button>
          {o.hr && (
            <Button size="sm" variant="ghost" disabled={set.isPending} onClick={() => save(true)}>
              Back to the punches and the rule
            </Button>
          )}
        </div>
      )}
      {canEdit && editing && (
        <form
          className="space-y-3 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(false);
          }}
        >
          {!o.allowed && (
            <p
              className="bg-warning-soft text-warning flex gap-2 rounded-md p-2 text-xs"
              role="alert"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Overtime is not paid for {p.designation ?? 'this person'}. You can still add it, but
                you must give a reason, it will show as a warning on the payslip, and it is recorded
                under your name.
              </span>
            </p>
          )}
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => (
              <div key={k.key} className="space-y-1">
                <Label htmlFor={`ot-${k.key}`} className="text-xs">
                  {k.label} (hours)
                </Label>
                <Input
                  id={`ot-${k.key}`}
                  inputMode="decimal"
                  className="tabular"
                  placeholder="0"
                  value={text[k.key]}
                  onChange={(e) => setText((t) => ({ ...t, [k.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ot-note" className="text-xs">
              {o.allowed ? 'Why (optional)' : 'Why (needed)'}
            </Label>
            <Input
              id="ot-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Covered the Diwali rush; approved by the owner"
            />
          </div>
          {error && (
            <p role="alert" className="text-danger text-xs">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={set.isPending}>
              {set.isPending ? 'Saving…' : 'Save'}
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
