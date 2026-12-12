'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ApiError } from '@/lib/api/client';
import { useConfirmProbation, useExtendProbation } from '@/lib/api/hr-lifecycle';
import { businessDate, formatDay } from '@/lib/format';
import { addMonths, type ProbationInfo } from '@/lib/hr-probation';
import { cn } from '@/lib/utils';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const TONE = {
  ON: 'bg-blue-50 text-blue-700',
  SOON: 'bg-amber-50 text-amber-800',
  OVERDUE: 'bg-red-50 text-red-700',
} as const;

/** The employees table's probation column: status, and confirm or extend without leaving the table. */
export function ProbationCell({ userId, name, info, endsOn, canEdit }: { userId: string; name: string; info: ProbationInfo; endsOn: string | null; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(businessDate());
  const [note, setNote] = useState('');
  const confirm = useConfirmProbation(userId);
  const extend = useExtendProbation(userId);
  if (info.state === 'NONE') return <span className="text-muted-foreground">—</span>;
  if (info.state === 'CONFIRMED') return <span className="text-muted-foreground text-xs">Confirmed</span>;
  const days = info.days!;
  const text = info.state === 'OVERDUE' ? `Overdue ${-days} day${-days === 1 ? '' : 's'}` : days === 0 ? 'Ends today' : `${days} day${days === 1 ? '' : 's'} left`;
  const today = businessDate();
  const base = endsOn && endsOn > today ? endsOn : today;
  const done = (msg: string) => ({
    onSuccess: () => {
      toast.success(msg);
      setOpen(false);
      setNote('');
    },
    onError: (e: unknown) => toast.error(message(e)),
  });
  return (
    <div className="flex flex-col items-start gap-1">
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', TONE[info.state])} title={endsOn ? `Ends ${formatDay(endsOn)}` : undefined}>
        On probation · {text}
      </span>
      {canEdit && (
        <Popover open={open} onOpenChange={(o) => (setOpen(o), o && setDate(today))}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs">
              Confirm now
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <p className="text-sm font-medium">{name}</p>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                confirm.mutate({ date, note: note.trim() || null }, done('Confirmed'));
              }}
            >
              <div className="space-y-1">
                <Label htmlFor={`pc-${userId}`} className="text-xs">
                  Confirmed from
                </Label>
                <Input id={`pc-${userId}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <Input aria-label="Note (optional)" placeholder="Note (optional)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button type="submit" size="sm" className="w-full" disabled={confirm.isPending}>
                Confirm
              </Button>
            </form>
            <div className="border-t pt-2">
              <p className="text-muted-foreground mb-1.5 text-xs">Or extend probation</p>
              <div className="flex gap-1.5">
                {[1, 3, 6].map((m) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={extend.isPending}
                    onClick={() => extend.mutate({ probationEndsOn: addMonths(base, m), reason: `Extended by ${m} month${m === 1 ? '' : 's'}` }, done(`Extended to ${formatDay(addMonths(base, m))}`))}
                  >
                    +{m} mo
                  </Button>
                ))}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
