'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useQueryClient } from '@tanstack/react-query';
import { Checkbox } from '@/components/ui/checkbox';
import { api, ApiError } from '@/lib/api/client';
import { useConfirmProbation, useExtendProbation } from '@/lib/api/hr-lifecycle';
import { businessDate, formatDay } from '@/lib/format';
import { addMonths, type ProbationInfo } from '@/lib/hr-probation';
import { cn } from '@/lib/utils';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

const TONE = {
  ON: 'bg-secondary text-secondary-foreground',
  SOON: 'bg-amber-100 text-amber-800 font-semibold',
  OVERDUE: 'bg-red-100 text-red-700 font-semibold',
} as const;

/** The chip behind a name: "Probation +20" (days left) or "Probation -558" (overdue). Nothing when not on probation. */
export function ProbationChip({ info, endsOn, onClick }: { info: ProbationInfo; endsOn: string | null; onClick?: () => void }) {
  if (info.state === 'NONE' || info.state === 'CONFIRMED') return null;
  const days = info.days!;
  const overdue = info.state === 'OVERDUE';
  const words = overdue ? `${-days} day${-days === 1 ? '' : 's'} overdue to confirm` : days === 0 ? 'Probation ends today' : `${days} day${days === 1 ? '' : 's'} left in probation`;
  const tip = `${words}${endsOn ? ` · ${overdue ? 'ended' : 'ends'} ${formatDay(endsOn)}` : ''}${onClick ? ' · click to confirm or extend' : ''}`;
  const label = `Probation ${overdue ? '-' : '+'}${Math.abs(days)}`;
  const cls = cn('tabular ml-2 inline-block rounded-full px-1.5 text-xs font-medium', TONE[info.state]);
  return onClick ? (
    <button type="button" className={cn(cls, 'hover:underline')} title={tip} aria-label={tip} onClick={onClick}>
      {label}
    </button>
  ) : (
    <span className={cn(cls, 'cursor-help')} title={tip} aria-label={tip}>
      {label}
    </span>
  );
}

/** Confirm a person's probation now, or extend it: opened from the row's ⋯ menu. */
export function ProbationDialog({ userId, name, endsOn, onClose }: { userId: string; name: string; endsOn: string | null; onClose: () => void }) {
  const today = businessDate();
  const [mode, setMode] = useState<'confirm' | 'extend'>('confirm');
  // Overdue: confirm as of the day it ended, not today.
  const overdueEnd = endsOn && endsOn < today ? endsOn : null;
  const [date, setDate] = useState(overdueEnd ?? today);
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
    setDate(m === 'confirm' ? (overdueEnd ?? today) : addMonths(base, 3));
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

export interface OverdueRow {
  userId: string;
  name: string;
  endsOn: string;
  /** Days past the end (positive). */
  overdueDays: number;
}

/** Records old probations as completed, each on the day it ended. Recent ones start unticked. */
export function BulkConfirmDialog({ rows, onClose }: { rows: OverdueRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.filter((r) => r.overdueDays > 30).map((r) => r.userId)));
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const r of rows.filter((x) => picked.has(x.userId))) {
      try {
        await api(`/hr/employees/${r.userId}/lifecycle/confirm`, { method: 'POST', body: { date: r.endsOn, note: 'Old record: probation completed on its end date' } });
        ok += 1;
      } catch {
        failed.push(r.name);
      }
    }
    await qc.invalidateQueries({ queryKey: ['hr'] });
    setBusy(false);
    if (ok) toast.success(`${ok} marked as completed`);
    if (failed.length) toast.error(`Could not update: ${failed.join(', ')}`);
    if (!failed.length) onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark old probations as completed</DialogTitle>
          <DialogDescription>Each person is confirmed on the day their probation ended. Recent ones (30 days or less) start unticked, because they may genuinely still need a decision.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-sm">
          {rows.map((r) => (
            <li key={r.userId} className="flex items-center gap-3 px-3 py-2">
              <Checkbox
                id={`bc-${r.userId}`}
                checked={picked.has(r.userId)}
                onCheckedChange={(c) =>
                  setPicked((p) => {
                    const n = new Set(p);
                    if (c === true) n.add(r.userId);
                    else n.delete(r.userId);
                    return n;
                  })
                }
              />
              <Label htmlFor={`bc-${r.userId}`} className="flex-1 font-normal">
                {r.name}
              </Label>
              <span className="text-muted-foreground tabular text-xs">
                ended {formatDay(r.endsOn)} · {r.overdueDays} days ago
              </span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void run()} disabled={busy || picked.size === 0}>
            {busy ? 'Saving…' : `Mark ${picked.size} as completed`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
