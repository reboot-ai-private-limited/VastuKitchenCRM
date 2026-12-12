'use client';

import type { BoardLedgerDto } from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useAdjustDay, useClearDayAdjust } from '@/lib/api/hr-attendance';
import { useGrantLeave, useLeaveTypes } from '@/lib/api/hr-leave';
import { Switch } from '@/components/ui/switch';
import { formatDay } from '@/lib/format';
import { hm } from '@/lib/hr-salary';

type Choice = 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE' | 'WEEKLY_OFF' | 'HOLIDAY';

const CHOICES: Array<{ value: Choice; label: string }> = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'HALF_DAY', label: 'Half day' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'LEAVE', label: 'Leave' },
  { value: 'WEEKLY_OFF', label: 'Weekly off' },
  { value: 'HOLIDAY', label: 'Holiday' },
];

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** The status of a ledger day as one of the choices above. */
export function choiceOf(l: Pick<BoardLedgerDto, 'status' | 'leaveType'> | null): Choice {
  if (!l) return 'PRESENT';
  if (l.status === 'LEAVE') return 'LEAVE';
  if (l.status === 'FUTURE') return 'PRESENT';
  return l.status;
}

const minutesText = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const parseMinutes = (t: string): number | null => {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t.trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(t);
  return t.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 24 ? Math.round(n * 60) : null;
};

/**
 * HR edits one person's day: status, in and out times, overtime and a note. The records are kept
 * as they were; payroll and every report read the day with this edit over it.
 */
export function EditDayDialog({
  userId,
  name,
  date,
  ledger,
  graceMinutes,
  onClose,
}: {
  userId: string;
  name: string;
  date: string;
  /** The day as it counts now (null when it could not be read). */
  ledger: BoardLedgerDto | null;
  /** The company's overtime grace, to explain a day whose extra time was too small to count. */
  graceMinutes?: number;
  onClose: () => void;
}) {
  const save = useAdjustDay(userId);
  const clear = useClearDayAdjust(userId);
  const grant = useGrantLeave();
  const types = useLeaveTypes();
  const leaveTypes = (types.data ?? []).filter((t) => t.active);
  const base = ledger?.original ?? ledger;
  const [choice, setChoice] = useState<Choice>(choiceOf(ledger));
  const [inTime, setInTime] = useState(ledger?.inTime ?? '');
  const [outTime, setOutTime] = useState(ledger?.outTime ?? '');
  const [overtime, setOvertime] = useState(ledger ? minutesText(ledger.overtimeMinutes) : '0:00');
  const [note, setNote] = useState(ledger?.note ?? '');
  const [leaveCode, setLeaveCode] = useState<string>('');
  const [unpaid, setUnpaid] = useState(ledger?.leaveType === 'Unpaid leave');
  const [error, setError] = useState<string | null>(null);
  const otMinutes = parseMinutes(overtime);
  const busy = save.isPending || clear.isPending || grant.isPending;
  const code = leaveCode || leaveTypes.find((t) => t.code === ledger?.leaveType || t.name === ledger?.leaveType)?.code || leaveTypes[0]?.code || '';
  const baseIsLeave = (ledger?.original ? ledger.original.status : ledger?.status) === 'LEAVE';
  const problem =
    otMinutes === null
      ? 'Overtime as hours and minutes, like 1:30'
      : inTime && outTime && inTime === outTime
        ? 'In and out are the same time'
        : choice === 'LEAVE' && !baseIsLeave && !code
          ? 'Pick a leave type'
          : null;

  function submit() {
    setError(null);
    // Only what differs from the records is sent, so the rest keeps following them.
    const baseChoice = ledger?.original ? choiceOf({ status: ledger.original.status as BoardLedgerDto['status'], leaveType: null }) : choiceOf(ledger);
    const statusChanged = choice !== baseChoice;
    // Leave comes from the leave records (type, balance, paid or not), so it is added there.
    const addLeave = choice === 'LEAVE' && !baseIsLeave;
    const body = {
      date,
      ...(statusChanged && choice !== 'LEAVE' ? { status: choice } : {}),
      ...((inTime || null) !== (base?.inTime ?? null) ? { inTime: inTime || null } : {}),
      ...((outTime || null) !== (base?.outTime ?? null) ? { outTime: outTime || null } : {}),
      ...(otMinutes !== null && (ledger?.overtimeSet || otMinutes !== (base?.overtimeMinutes ?? 0)) ? { overtimeMinutes: otMinutes } : {}),
      note: note.trim() || null,
    };
    const something = Object.keys(body).length > 2 || !!body.note || !!ledger?.edited;
    if (!something && !addLeave) {
      setError('Change something about the day first.');
      return;
    }
    const done = () => {
      toast.success('Day saved');
      onClose();
    };
    const saveRest = () => (something ? save.mutate(body, { onSuccess: done, onError: (e) => setError(message(e)) }) : done());
    if (addLeave)
      grant.mutate(
        { userId, typeCode: code, from: date, to: date, halfDay: false, unpaid, reason: note.trim() || 'Added by HR from attendance' },
        { onSuccess: saveRest, onError: (e) => setError(message(e)) },
      );
    else saveRest();
  }

  const raw = ledger?.rawOvertime ?? 0;
  const hint =
    ledger && !ledger.overtimeSet && raw > 0 && ledger.overtimeMinutes !== raw
      ? ledger.overtimeMinutes === 0 && graceMinutes
        ? `${hm(raw)} beyond the day, not counted: under the ${graceMinutes}-minute grace.`
        : `${hm(raw)} beyond the day, counted as ${hm(ledger.overtimeMinutes)} after the grace and blocks.`
      : null;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit this day</DialogTitle>
          <DialogDescription>
            {name} · {formatDay(date)}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ed-status">Day is</Label>
            <Select value={choice} onValueChange={(v) => setChoice(v as Choice)}>
              <SelectTrigger id="ed-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHOICES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {choice === 'LEAVE' && (
            baseIsLeave ? (
              <p className="bg-muted rounded-md p-2 text-xs">
                This day is already on leave{ledger?.leaveType ? ` (${ledger.leaveType})` : ''}. Change or cancel it on the Leave page.
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="ed-leave">Leave type</Label>
                <Select value={code} onValueChange={setLeaveCode}>
                  <SelectTrigger id="ed-leave">
                    <SelectValue placeholder="Pick a type" />
                  </SelectTrigger>
                  <SelectContent>
                    {leaveTypes.map((t) => (
                      <SelectItem key={t.code} value={t.code}>
                        {t.name} ({t.code}){t.paid ? '' : ' · unpaid'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <label className="flex items-center gap-2 text-sm">
                  <Switch size="sm" checked={unpaid} onCheckedChange={setUnpaid} /> Unpaid, whatever the type says (loss of pay)
                </label>
                <p className="text-muted-foreground text-xs">Added to their leave: a paid type uses their balance.</p>
              </div>
            )
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ed-in">In</Label>
              <Input id="ed-in" type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ed-out">Out</Label>
              <Input id="ed-out" type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ed-ot">Overtime (hours:minutes)</Label>
            <Input id="ed-ot" inputMode="numeric" value={overtime} placeholder="0:00" onChange={(e) => setOvertime(e.target.value)} />
            {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
            {ledger?.overtimeSet && <p className="text-muted-foreground text-xs">Typed by HR, so it is paid even when the company does not pay overtime.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ed-note">Reason</Label>
            <Input id="ed-note" value={note} maxLength={300} placeholder="e.g. Worked at the Siliguri site" onChange={(e) => setNote(e.target.value)} />
          </div>
          {ledger?.edited && base && (
            <p className="bg-muted rounded-md p-2 text-xs">
              Attendance records said: {base.status.replace('_', ' ').toLowerCase()}
              {base.inTime ? `, in ${base.inTime}` : ''}
              {base.outTime ? `, out ${base.outTime}` : ''}.
            </p>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="sm:justify-between">
          {ledger?.edited ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                clear.mutate(date, {
                  onSuccess: () => {
                    toast.success('Back to the records');
                    onClose();
                  },
                  onError: (e) => setError(message(e)),
                })
              }
            >
              Undo my edit
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy || !!problem} title={problem ?? undefined}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A day of a person's ledger as the edit dialog wants it. */
export function ledgerOfDay(d: {
  status: BoardLedgerDto['status'];
  inTime: string | null;
  outTime: string | null;
  workedMinutes: number | null;
  leaveType: string | null;
  overtimeMinutes?: number | undefined;
  rawOvertime?: number | undefined;
  otSet?: boolean | undefined;
  edited?: boolean | undefined;
  note?: string | null | undefined;
  original?: BoardLedgerDto['original'] | undefined;
}): BoardLedgerDto {
  return {
    status: d.status,
    inTime: d.inTime,
    outTime: d.outTime,
    workedMinutes: d.workedMinutes,
    overtimeMinutes: d.overtimeMinutes ?? 0,
    rawOvertime: d.rawOvertime ?? 0,
    overtimeSet: d.otSet ?? false,
    edited: d.edited ?? false,
    note: d.note ?? null,
    leaveType: d.leaveType,
    original: d.original ?? null,
  };
}
