'use client';

import { LEAD_STATUSES, type LeadDto, type LeadStatus } from '@vastu/contracts';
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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import {
  useAssignLead,
  useChangeLeadStatus,
  useLeadTeamCandidates,
  useSalespeople,
} from '@/lib/api/leads';
import { useWonProjects, WonProjects } from './won-projects';
import { ROLE_LABEL } from '@/lib/hr';
import { STATUS_LABEL, statusesFor , localDay } from '@/lib/leads';

/** These statuses ask for a date (and measurement for who measures). */
export const STATUSES_NEEDING_INPUT: ReadonlySet<LeadStatus> = new Set([
  'LOST',
  'WON',
  'FOLLOW_UP',
  'MEASUREMENT_SCHEDULED',
  'DESIGN_ESTIMATE_SCHEDULED',
]);

const todayIso = () => localDay(new Date());

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Any → any. Lost needs a reason; Won asks for confirmation because it is final. */
export function StatusDialog({
  lead,
  initial,
  onClose,
}: {
  lead: LeadDto;
  /** Preselect a target (e.g. from a drag); otherwise the current status. */
  initial?: LeadStatus;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<LeadStatus>(initial ?? lead.status);
  const [note, setNote] = useState('');
  const [reasonEdit, setReason] = useState<string | null>(null);
  const [dateEdit, setDate] = useState<string | null>(null);
  const [timeEdit, setTime] = useState<string | null>(null);
  const [actionEdit, setNextAction] = useState<string | null>(null);
  const [measurerId, setMeasurerId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const change = useChangeLeadStatus();
  const { user } = useAuth();
  const options = statusesFor(user?.role);

  const lost = status === 'LOST';
  const followUp = status === 'FOLLOW_UP';
  const measurement = status === 'MEASUREMENT_SCHEDULED';
  const estimate = status === 'DESIGN_ESTIMATE_SCHEDULED';
  const needsDate = followUp || measurement || estimate;
  const people = useLeadTeamCandidates(lead.id, 'OTHER', measurement);
  const measurers = [...(people.data ?? [])].sort(
    (a, b) => Number(b.role === 'MEASUREMENT') - Number(a.role === 'MEASUREMENT'),
  );
  const unchanged = status === lead.status;
  // What the lead already holds for this status fills the form until something else is typed.
  const current = followUp
    ? lead.nextFollowUpAt
    : measurement
      ? lead.measurementAt
      : estimate
        ? lead.estimateAt
        : null;
  const date = dateEdit ?? (current ? localDay(current) : '');
  const time =
    timeEdit ??
    (measurement && current ? new Date(current).toTimeString().slice(0, 5) : '11:00');
  const reason = reasonEdit ?? (lost ? (lead.lostReason ?? '') : '');
  const nextAction = actionEdit ?? (followUp ? (lead.nextAction ?? '') : '');
  const dateMoved = dateEdit !== null || timeEdit !== null;
  // The same status again needs something new to record.
  const somethingNew =
    dateMoved ||
    note.trim() !== '' ||
    measurerId !== '' ||
    (lost && reason.trim() !== (lead.lostReason ?? '')) ||
    (followUp && nextAction.trim() !== '' && nextAction.trim() !== (lead.nextAction ?? ''));
  const nothingToSave = unchanged && (status === 'WON' || !somethingNew);
  const askProjects = status === 'WON' && !unchanged && lead.winOpensProjects === true;
  const won = useWonProjects(lead, askProjects);
  const missingReason = lost && reason.trim() === '';
  const missingDate = needsDate && date === '';
  // Follow-up and estimate are a day; measurement is a visit at a time.
  // An untouched date keeps its exact time, so it does not count as moved.
  const when = () =>
    !dateMoved && current
      ? new Date(current)
      : new Date(`${date}T${measurement ? time : '09:00'}`);

  function submit() {
    setError(null);
    change.mutate(
      {
        id: lead.id,
        status,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(lost ? { lostReason: reason.trim() } : {}),
        ...(followUp ? { followUpAt: when() } : {}),
        ...(followUp && nextAction.trim() ? { nextAction: nextAction.trim() } : {}),
        ...(measurement || estimate ? { scheduledAt: when() } : {}),
        ...(measurement && measurerId ? { measurerId } : {}),
        ...won.body(),
      },
      {
        onSuccess: () => {
          toast.success(
            unchanged ? `${lead.name} updated` : `${lead.name} moved to ${STATUS_LABEL[status]}`,
          );
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !change.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Change status</DialogTitle>
          <DialogDescription>{lead.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="lead-status">Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as LeadStatus)}>
              <SelectTrigger id="lead-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEAD_STATUSES.filter((s) => s === lead.status || options.includes(s)).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!unchanged &&
            LEAD_STATUSES.indexOf(status) < LEAD_STATUSES.indexOf(lead.status) &&
            status !== 'LOST' && (
              <p className="bg-warning-soft text-warning rounded-md p-3 text-sm">
                Moving back to <strong>{STATUS_LABEL[status]}</strong>. That step is redone; the
                history keeps every change.
              </p>
            )}
          {needsDate && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="status-date">
                  {followUp ? 'Follow up on' : measurement ? 'Measurement on' : 'Estimate on'}
                </Label>
                <Input
                  id="status-date"
                  type="date"
                  min={todayIso()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              {measurement && (
                <div className="space-y-1.5">
                  <Label htmlFor="status-time">At</Label>
                  <Input
                    id="status-time"
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </div>
              )}
              {followUp && (
                <p className="text-muted-foreground self-end pb-2 text-xs">
                  The owner gets a reminder at 9 am that day.
                </p>
              )}
            </div>
          )}
          {followUp && (
            <div className="space-y-1.5">
              <Label htmlFor="next-action">What to do (optional)</Label>
              <Input
                id="next-action"
                value={nextAction}
                maxLength={200}
                onChange={(e) => setNextAction(e.target.value)}
                placeholder="e.g. Send the revised quote"
              />
            </div>
          )}
          {measurement && (
            <div className="space-y-1.5">
              <Label htmlFor="measurer">Who measures (optional)</Label>
              <Select value={measurerId} onValueChange={setMeasurerId}>
                <SelectTrigger id="measurer" className="w-full">
                  <SelectValue placeholder={people.isPending ? 'Loading…' : 'Choose a person'} />
                </SelectTrigger>
                <SelectContent>
                  {measurers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} · {ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">
                They join the lead’s team, see it on their phone and get its alerts.
              </p>
            </div>
          )}
          {lost && (
            <div className="space-y-1.5">
              <Label htmlFor="lost-reason">Why was this lost?</Label>
              <Textarea
                id="lost-reason"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Went with another vendor"
              />
            </div>
          )}
          {status === 'WON' && !unchanged && (
            <p className="bg-primary-soft text-primary-hover rounded-md p-3 text-sm">
              Marking this lead as won creates the customer account
              {askProjects ? ' and the projects ticked below' : ''}. A won lead is then locked.
            </p>
          )}
          {askProjects && <WonProjects won={won} />}
          <div className="space-y-1.5">
            <Label htmlFor="status-note">Note (optional)</Label>
            <Textarea
              id="status-note"
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={change.isPending}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={
              nothingToSave || missingReason || missingDate || !won.ready || change.isPending
            }
          >
            {change.isPending ? 'Saving…' : status === 'WON' ? 'Mark as won' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const NONE = '__none__';

/** Assign to an active sales person or Admin. Admin can also unassign. */
export function AssignDialog({ lead, onClose }: { lead: LeadDto; onClose: () => void }) {
  const { user: me } = useAuth();
  const users = useSalespeople(true);
  const [userId, setUserId] = useState<string>(lead.assignedTo?.id ?? NONE);
  const [error, setError] = useState<string | null>(null);
  const assign = useAssignLead();

  function submit() {
    setError(null);
    assign.mutate(
      { id: lead.id, userId: userId === NONE ? null : userId },
      {
        onSuccess: () => {
          toast.success(userId === NONE ? 'Lead unassigned' : 'Lead assigned');
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !assign.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign lead</DialogTitle>
          <DialogDescription>{lead.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="assignee">Assigned to</Label>
          <Select value={userId} onValueChange={setUserId} disabled={users.isPending}>
            <SelectTrigger id="assignee" className="w-full">
              <SelectValue placeholder={users.isPending ? 'Loading…' : 'Choose'} />
            </SelectTrigger>
            <SelectContent>
              {me?.role === 'ADMIN' && <SelectItem value={NONE}>Unassigned</SelectItem>}
              {users.data?.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {users.isError && <p className="text-danger text-xs">Couldn’t load the sales team.</p>}
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={assign.isPending}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={assign.isPending || userId === (lead.assignedTo?.id ?? NONE)}
          >
            {assign.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
