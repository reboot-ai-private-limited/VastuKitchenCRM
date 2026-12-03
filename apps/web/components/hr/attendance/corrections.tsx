'use client';

import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { AttendanceDayDto, RegularizationDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import {
  useCancelRegularization,
  useDecideRegularization,
  useRegularizations,
  useRequestRegularization,
} from '@/lib/api/hr-attendance';
import { formatDay, formatTime, relativeAge } from '@/lib/format';
import { clockToInstant, instantToClock, isClock } from '@/lib/hr';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

export const REG_STATUS_LABEL: Record<RegularizationDto['status'], string> = {
  PENDING: 'Waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

/** Why the times cannot be sent, or null (mirrors the API). */
export function requestProblem(input: {
  inAt: string;
  outAt: string;
  reason: string;
}): string | null {
  if (!isClock(input.inAt)) return 'Enter the in time as HH:MM.';
  if (input.outAt && !isClock(input.outAt))
    return 'Enter the out time as HH:MM, or leave it empty.';
  if (input.outAt && input.outAt < input.inAt) return 'The out time must be after the in time.';
  if (input.reason.trim().length < 3) return 'Say why, so your lead can decide.';
  return null;
}

/** A person asks their lead (or HR) to correct one of their own days. */
export function RequestCorrectionDialog({
  date,
  day,
  onClose,
}: {
  date: string;
  day: AttendanceDayDto | null;
  onClose: () => void;
}) {
  const send = useRequestRegularization();
  const [inAt, setInAt] = useState(day?.inAt ? instantToClock(day.inAt) : '');
  const [outAt, setOutAt] = useState(day?.outAt ? instantToClock(day.outAt) : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = requestProblem({ inAt, outAt, reason });
    if (problem) return setError(problem);
    setError(null);
    send.mutate(
      {
        date,
        inAt: clockToInstant(date, inAt),
        outAt: outAt ? clockToInstant(date, outAt) : null,
        reason: reason.trim(),
      },
      {
        onSuccess: () => {
          toast.success('Sent for approval');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !send.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Ask to correct {formatDay(date)}</DialogTitle>
            <DialogDescription>
              Your team lead or HR approves it; until then the day stays as it is.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="req-in">In</Label>
              <Input
                id="req-in"
                type="time"
                required
                value={inAt}
                onChange={(e) => setInAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="req-out">Out (optional)</Label>
              <Input
                id="req-out"
                type="time"
                value={outAt}
                onChange={(e) => setOutAt(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="req-reason">Why</Label>
            <Textarea
              id="req-reason"
              maxLength={300}
              rows={3}
              placeholder="Phone was off; I was at the Sevoke Road site from 9:30"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={send.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending}>
              {send.isPending ? 'Sending…' : 'Send for approval'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const times = (inAt: string | null, outAt: string | null) =>
  inAt ? `${formatTime(inAt)} – ${outAt ? formatTime(outAt) : 'no out'}` : 'nothing recorded';

/** My requests for a date (shown in my month's day panel). */
export function MyRequestsForDay({ date }: { date: string }) {
  const q = useRegularizations('mine');
  const cancel = useCancelRegularization();
  const mine = (q.data ?? []).filter((r) => r.date === date).slice(0, 3);
  if (mine.length === 0) return null;
  return (
    <ul className="space-y-2 border-t pt-3 text-xs">
      {mine.map((r) => (
        <li key={r.id} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Badge
              variant={
                r.status === 'PENDING'
                  ? 'secondary'
                  : r.status === 'APPROVED'
                    ? 'default'
                    : 'outline'
              }
            >
              {REG_STATUS_LABEL[r.status]}
            </Badge>
            {r.status === 'PENDING' && (
              <Button
                variant="ghost"
                size="sm"
                disabled={cancel.isPending}
                onClick={() =>
                  cancel.mutate(r.id, {
                    onSuccess: () => toast.success('Request cancelled'),
                    onError: (e) => toast.error(message(e)),
                  })
                }
              >
                Cancel request
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            Asked for {times(r.inAt, r.outAt)} · {r.reason}
            {r.decidedByName && ` · ${r.decidedByName}`}
            {r.decisionNote && `: ${r.decisionNote}`}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Pending corrections the viewer may decide. Renders nothing when there are none. */
export function CorrectionsInbox() {
  const q = useRegularizations('inbox', 'PENDING');
  const decide = useDecideRegularization();
  const [rejecting, setRejecting] = useState<RegularizationDto | null>(null);
  const [note, setNote] = useState('');
  const items = q.data ?? [];
  if (items.length === 0) return null;

  const run = (r: RegularizationDto, decision: 'APPROVE' | 'REJECT', n: string | null) =>
    decide.mutate(
      { id: r.id, decision, note: n },
      {
        onSuccess: () => {
          toast.success(
            decision === 'APPROVE' ? `${r.userName}'s day corrected` : 'Request rejected',
          );
          setRejecting(null);
          setNote('');
        },
        onError: (e) => toast.error(message(e)),
      },
    );

  return (
    <section className="bg-card shadow-card rounded-xl border" aria-labelledby="corrections-title">
      <h2 id="corrections-title" className="border-b px-4 py-3 text-sm font-semibold">
        Corrections to approve <Badge variant="secondary">{items.length}</Badge>
      </h2>
      <ul className="divide-y text-sm">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p>
                <span className="font-medium">{r.userName}</span> · {formatDay(r.date)}
              </p>
              <p className="text-muted-foreground text-xs">
                Now: {times(r.before.inAt, r.before.outAt)} → asks for{' '}
                <span className="text-foreground font-medium">{times(r.inAt, r.outAt)}</span>
              </p>
              <p className="text-xs">
                “{r.reason}” · {relativeAge(r.createdAt)}
              </p>
            </div>
            {r.canDecide && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={decide.isPending}
                  onClick={() => run(r, 'APPROVE', null)}
                >
                  <Check /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={decide.isPending}
                  onClick={() => setRejecting(r)}
                >
                  <X /> Reject
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {rejecting && (
        <Dialog open onOpenChange={(o) => !o && setRejecting(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reject {rejecting.userName}&apos;s correction?</DialogTitle>
              <DialogDescription>
                The day stays as it is. They will see your note.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              aria-label="Note"
              maxLength={300}
              rows={3}
              placeholder="Why (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <DialogFooter>
              <Button variant="ghost" onClick={() => setRejecting(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={decide.isPending}
                onClick={() => run(rejecting, 'REJECT', note.trim() || null)}
              >
                Reject
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
