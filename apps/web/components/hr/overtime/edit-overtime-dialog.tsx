'use client';

import type { BoardLedgerDto } from '@vastu/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useAdjustDay } from '@/lib/api/hr-attendance';
import { formatDay } from '@/lib/format';
import { attendanceHref } from '@/lib/hr';
import { hm } from '@/lib/hr-salary';

const toMinutes = (t: string): number | null => {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t.trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(t);
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 24 ? Math.round(n * 60) : null;
};
const text = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

/**
 * Change only the overtime of one day (add, remove or set it). The day's status and times are
 * changed in Attendance; whatever HR already edited there is kept.
 */
export function EditOvertimeDialog({ userId, name, date, ledger, month, onClose }: { userId: string; name: string; date: string; ledger: BoardLedgerDto; month: string; onClose: () => void }) {
  const save = useAdjustDay(userId);
  const [value, setValue] = useState(text(ledger.overtimeMinutes));
  const [note, setNote] = useState(ledger.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const minutes = toMinutes(value);
  const o = ledger.original;

  /** Keeps HR's earlier edit of the day (status, times) and sets the overtime (or leaves it to the hours). */
  function submit(overtimeMinutes: number | undefined) {
    setError(null);
    const statusEdited = !!o && o.status !== ledger.status;
    save.mutate(
      {
        date,
        ...(statusEdited ? { status: ledger.status === 'FUTURE' ? 'PRESENT' : ledger.status, ...(ledger.status === 'LEAVE' ? { unpaid: ledger.leaveType === 'Unpaid leave' } : {}) } : {}),
        ...(o && ledger.inTime !== o.inTime ? { inTime: ledger.inTime } : {}),
        ...(o && ledger.outTime !== o.outTime ? { outTime: ledger.outTime } : {}),
        ...(overtimeMinutes !== undefined ? { overtimeMinutes } : {}),
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success('Overtime saved');
          onClose();
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
      },
    );
  }

  const raw = ledger.rawOvertime;
  return (
    <Dialog open onOpenChange={(x) => !x && !save.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Overtime for this day</DialogTitle>
          <DialogDescription>
            {name} · {formatDay(date)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="bg-muted rounded-md p-2 text-xs">
            Worked {ledger.workedMinutes ? hm(ledger.workedMinutes) : 'nothing'}
            {ledger.inTime ? ` (${ledger.inTime}–${ledger.outTime ?? '?'})` : ''}.{' '}
            {raw > 0 ? `${hm(raw)} beyond the day${ledger.overtimeMinutes !== raw && !ledger.overtimeSet ? `, counted as ${hm(ledger.overtimeMinutes)} after the grace` : ''}.` : 'Nothing beyond the day.'}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="eo-ot">Overtime (hours:minutes)</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="eo-ot" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-28" />
              <Button type="button" variant="outline" size="sm" onClick={() => setValue(text(Math.min(24 * 60, (minutes ?? 0) + 30)))}>+30m</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setValue(text(Math.max(0, (minutes ?? 0) - 30)))}>−30m</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setValue('0:00')}>None</Button>
            </div>
            {ledger.overtimeSet && <p className="text-muted-foreground text-xs">Typed by HR. “Use the counted time” goes back to what the hours give.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eo-note">Reason</Label>
            <Input id="eo-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Stayed for the delivery" />
          </div>
          {error && <p role="alert" className="text-danger text-sm">{error}</p>}
          <p className="text-muted-foreground text-xs">
            To change the status or the in and out times,{' '}
            <Link className="text-primary underline" href={attendanceHref({ userId, month })}>open their attendance</Link>.
          </p>
        </div>
        <DialogFooter className="sm:justify-between">
          {ledger.overtimeSet ? (
            <Button variant="ghost" disabled={save.isPending} onClick={() => submit(undefined)}>Use the counted time</Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button disabled={save.isPending || minutes === null} onClick={() => submit(minutes ?? 0)}>{save.isPending ? 'Saving…' : 'Save'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
