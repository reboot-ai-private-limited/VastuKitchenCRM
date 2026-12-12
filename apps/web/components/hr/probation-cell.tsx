'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useConfirmProbation, useExtendProbation } from '@/lib/api/hr-lifecycle';
import { businessDate, formatDay } from '@/lib/format';
import { addMonths, type ProbationInfo } from '@/lib/hr-probation';
import { cn } from '@/lib/utils';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const TONE = { ON: 'text-blue-700', SOON: 'text-amber-700 font-medium', OVERDUE: 'text-red-700 font-medium' } as const;

/** The table's probation column: just the days left or overdue. Nothing for anyone not on probation. */
export function ProbationCell({ info, endsOn }: { info: ProbationInfo; endsOn: string | null }) {
  if (info.state === 'NONE' || info.state === 'CONFIRMED') return null;
  const days = info.days!;
  const words = info.state === 'OVERDUE' ? `${-days} day${-days === 1 ? '' : 's'} overdue` : days === 0 ? 'Ends today' : `${days} day${days === 1 ? '' : 's'} left`;
  const tip = `${words}${endsOn ? ` · ${info.state === 'OVERDUE' ? 'ended' : 'ends'} ${formatDay(endsOn)}` : ''}`;
  return (
    <span className={cn('tabular block cursor-help text-center text-sm', TONE[info.state])} title={tip} aria-label={tip}>
      {days}
    </span>
  );
}

/** Confirm a person's probation now, or extend it: opened from the row's ⋯ menu. */
export function ProbationDialog({ userId, name, endsOn, onClose }: { userId: string; name: string; endsOn: string | null; onClose: () => void }) {
  const today = businessDate();
  const [mode, setMode] = useState<'confirm' | 'extend'>('confirm');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const confirm = useConfirmProbation(userId);
  const extend = useExtendProbation(userId);
  const base = endsOn && endsOn > today ? endsOn : today;
  const busy = confirm.isPending || extend.isPending;
  const done = (msg: string) => ({
    onSuccess: () => {
      toast.success(msg);
      onClose();
    },
    onError: (e: unknown) => toast.error(message(e)),
  });
  function pick(m: 'confirm' | 'extend') {
    setMode(m);
    setDate(m === 'confirm' ? today : addMonths(base, 3));
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Probation · {name}</DialogTitle>
          <DialogDescription>{endsOn ? `Probation ends ${formatDay(endsOn)}.` : 'No probation end date is set.'}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2" role="tablist" aria-label="What to do">
          {(['confirm', 'extend'] as const).map((m) => (
            <Button key={m} type="button" size="sm" variant={mode === m ? 'default' : 'outline'} onClick={() => pick(m)}>
              {m === 'confirm' ? 'Confirm now' : 'Extend'}
            </Button>
          ))}
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'confirm') confirm.mutate({ date, note: note.trim() || null }, done('Confirmed'));
            else extend.mutate({ probationEndsOn: date, reason: note.trim() }, done(`Extended to ${formatDay(date)}`));
          }}
        >
          {mode === 'extend' && (
            <div className="flex gap-1.5">
              {[1, 3, 6].map((m) => (
                <Button key={m} type="button" size="sm" variant="outline" onClick={() => setDate(addMonths(base, m))}>
                  +{m} month{m === 1 ? '' : 's'}
                </Button>
              ))}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pd-date">{mode === 'confirm' ? 'Confirmed from' : 'New end of probation'}</Label>
            <Input id="pd-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pd-note">{mode === 'confirm' ? 'Note (optional)' : 'Why'}</Label>
            <Input id="pd-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} required={mode === 'extend'} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {mode === 'confirm' ? 'Confirm' : 'Extend'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
