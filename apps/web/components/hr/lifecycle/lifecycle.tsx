'use client';

import { CalendarClock, CheckCircle2, DoorOpen, FileText, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Surface, SurfaceContent, SurfaceDescription, SurfaceHeader, SurfaceTitle } from '@/components/hr/ui/surface';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api/client';
import {
  useCancelExit,
  useConfirmProbation,
  useExtendProbation,
  useLifecycleAlerts,
  usePersonLifecycle,
  useStartExit,
  useStartSettlement,
} from '@/lib/api/hr-lifecycle';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import { alertText, EVENT_LABEL, suggestedLastDay } from '@/lib/hr-lifecycle';
import { cn } from '@/lib/utils';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

export function SettlementShortcut({ userId }: { userId: string }) {
  const { user } = useAuth();
  const permissions = useMyPermissions();
  const settle = useStartSettlement(userId);
  const router = useRouter();
  if (user?.role !== 'ADMIN' && permissions.data?.salary.level !== 'EDIT') return null;
  return (
    <Button
      size="sm"
      disabled={settle.isPending}
      onClick={() => settle.mutate(undefined, {
        onSuccess: (run) => router.push(`/hr/payroll?run=${run.id}`),
        onError: (error) => toast.error(message(error)),
      })}
    >
      <FileText /> Final Settlement
    </Button>
  );
}

/** People needing a decision: shown on top of Employees. Nothing when there is nothing. */
export function LifecycleAlerts({
  onOpen,
}: {
  onOpen: (p: { userId: string; name: string }) => void;
}) {
  const q = useLifecycleAlerts();
  if (!q.data?.length) return null;
  return (
    <section className="bg-card shadow-card rounded-xl border" aria-labelledby="lc-alerts">
      <h2 id="lc-alerts" className="border-b px-4 py-3 text-sm font-semibold">
        To act on <Badge variant="secondary">{q.data.length}</Badge>
      </h2>
      <ul className="divide-y text-sm">
        {q.data.map((a) => (
          <li key={`${a.userId}-${a.kind}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{a.name}</span> ·{' '}
              <span className={cn(a.daysLeft < 0 && 'text-danger')}>{alertText(a)}</span>
              <span className="text-muted-foreground text-xs"> ({formatDay(a.date)})</span>
            </span>
            {(a.kind === 'LEAVING' || a.kind === 'SETTLEMENT_DUE') && <SettlementShortcut userId={a.userId} />}
            {a.kind === 'PROBATION_OVERDUE' && <ConfirmOnEndDate userId={a.userId} endedOn={a.date} />}
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpen({ userId: a.userId, name: a.name })}
            >
              Open
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Overdue probation: confirm as of the day it ended, in one click (extend is under Open). */
function ConfirmOnEndDate({ userId, endedOn }: { userId: string; endedOn: string }) {
  const confirm = useConfirmProbation(userId);
  return (
    <Button
      size="sm"
      disabled={confirm.isPending}
      title={`Confirm from ${formatDay(endedOn)}, the day probation ended`}
      onClick={() =>
        confirm.mutate(
          { date: endedOn, note: 'Confirmed from the day probation ended' },
          { onSuccess: () => toast.success('Confirmed'), onError: (e) => toast.error(message(e)) },
        )
      }
    >
      <CheckCircle2 /> Confirm
    </Button>
  );
}

const STATUS_LABEL = { ACTIVE: 'Working', NOTICE: 'Serving notice', EXITED: 'Left' } as const;

/** One person's employment: probation, contract, leaving, final settlement, timeline. */
export function LifecycleSheet({
  person,
  canEdit,
  canSettle,
  onClose,
}: {
  person: { userId: string; name: string };
  canEdit: boolean;
  canSettle: boolean;
  onClose: () => void;
}) {
  const q = usePersonLifecycle(person.userId);
  const d = q.data;
  return (
    <Surface open onOpenChange={(o) => !o && onClose()}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-lg">
        <SurfaceHeader>
          <SurfaceTitle>Employment · {person.name}</SurfaceTitle>
          <SurfaceDescription>
            {d
              ? `${STATUS_LABEL[d.status]}${d.joiningDate ? ` · joined ${formatDay(d.joiningDate)}` : ''}`
              : 'Loading…'}
          </SurfaceDescription>
        </SurfaceHeader>
        <div className="space-y-5 px-4 pb-6">
          {q.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : q.isError ? (
            <p className="text-danger text-sm">{message(q.error)}</p>
          ) : d ? (
            <>
              {!d.joiningDate && (
                <p className="bg-warning-soft text-warning rounded-md p-3 text-sm">
                  Set the joining date in their HR profile first.
                </p>
              )}
              {d.status === 'ACTIVE' && (
                <Probation
                  userId={d.userId}
                  probationEndsOn={d.probationEndsOn}
                  confirmedOn={d.confirmedOn}
                  canEdit={canEdit}
                />
              )}
              {d.contractEndsOn && (
                <p className="text-sm">
                  Contract ends <span className="font-medium">{formatDay(d.contractEndsOn)}</span>.
                  Change it in the HR profile.
                </p>
              )}
              <Exit d={d} canEdit={canEdit} canSettle={canSettle} />
              {d.events.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Timeline</h3>
                  <ol className="space-y-1.5 border-l pl-3 text-sm">
                    {d.events.map((e, i) => (
                      <li key={i}>
                        <span className="font-medium">{EVENT_LABEL[e.type]}</span> ·{' '}
                        {formatDay(e.date)}
                        <span className="text-muted-foreground block text-xs">
                          {e.note}
                          {e.byName && `${e.note ? ' · ' : ''}${e.byName}, ${formatDate(e.at)}`}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          ) : null}
        </div>
      </SurfaceContent>
    </Surface>
  );
}

function Probation({
  userId,
  probationEndsOn,
  confirmedOn,
  canEdit,
}: {
  userId: string;
  probationEndsOn: string | null;
  confirmedOn: string | null;
  canEdit: boolean;
}) {
  const confirm = useConfirmProbation(userId);
  const extend = useExtendProbation(userId);
  const [mode, setMode] = useState<'confirm' | 'extend' | null>(null);
  const [date, setDate] = useState(
    probationEndsOn && probationEndsOn < businessDate()
      ? businessDate()
      : (probationEndsOn ?? businessDate()),
  );
  const [reason, setReason] = useState('');
  if (confirmedOn)
    return (
      <p className="text-sm">
        Confirmed on <span className="font-medium">{formatDay(confirmedOn)}</span>.
      </p>
    );
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <p className="text-sm">
        {probationEndsOn ? (
          <>
            On probation until <span className="font-medium">{formatDay(probationEndsOn)}</span>.
          </>
        ) : (
          'No probation end set.'
        )}
      </p>
      {canEdit && mode === null && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setMode('confirm')}>
            <CheckCircle2 /> Confirm
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMode('extend')}>
            <CalendarClock /> Extend
          </Button>
        </div>
      )}
      {mode && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const done = {
              onSuccess: () => {
                toast.success(mode === 'confirm' ? 'Confirmed' : 'Probation extended');
                setMode(null);
              },
              onError: (err: unknown) => toast.error(message(err)),
            };
            if (mode === 'confirm') confirm.mutate({ date, note: reason.trim() || null }, done);
            else extend.mutate({ probationEndsOn: date, reason: reason.trim() }, done);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="lc-date" className="text-xs">
                {mode === 'confirm' ? 'Confirmed from' : 'New end of probation'}
              </Label>
              <Input
                id="lc-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="lc-reason" className="text-xs">
                {mode === 'confirm' ? 'Note (optional)' : 'Why'}
              </Label>
              <Input
                id="lc-reason"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required={mode === 'extend'}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={confirm.isPending || extend.isPending}>
              {mode === 'confirm' ? 'Confirm' : 'Extend'}
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Exit({
  d,
  canEdit,
  canSettle,
}: {
  d: NonNullable<ReturnType<typeof usePersonLifecycle>['data']>;
  canEdit: boolean;
  canSettle: boolean;
}) {
  const router = useRouter();
  const start = useStartExit(d.userId);
  const cancel = useCancelExit(d.userId);
  const settle = useStartSettlement(d.userId);
  const [open, setOpen] = useState(false);
  const [resignedOn, setResignedOn] = useState(businessDate());
  const [lastDay, setLastDay] = useState(suggestedLastDay(businessDate(), d.noticeDays));
  const [reason, setReason] = useState('');
  const [disableImmediately, setDisableImmediately] = useState(false);
  const [waived, setWaived] = useState(false);
  const [why, setWhy] = useState('');

  if (d.status === 'EXITED')
    return (
      <section className="space-y-2 rounded-lg border p-3 text-sm">
        <p>
          Left on{' '}
          <span className="font-medium">
            {d.lastWorkingDay ? formatDay(d.lastWorkingDay) : '—'}
          </span>
          {d.exitReason && ` · ${d.exitReason}`}. Their login is off.
        </p>
        {d.settlementRunId && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.push(`/hr/payroll?run=${d.settlementRunId}`)}
          >
            <FileText /> Final settlement
          </Button>
        )}
      </section>
    );

  if (d.status === 'NOTICE')
    return (
      <section className="space-y-2 rounded-lg border p-3 text-sm">
        <p>
          Resigned on{' '}
          <span className="font-medium">{d.resignedOn ? formatDay(d.resignedOn) : '—'}</span>; last
          working day{' '}
          <span className="font-medium">
            {d.lastWorkingDay ? formatDay(d.lastWorkingDay) : '—'}
          </span>
          {d.noticeWaived ? ' (notice waived)' : ''}. {d.exitReason}
        </p>
        <p className="text-muted-foreground text-xs">
          {d.loginDisabledAt && <>Login cutoff: {new Date(d.loginDisabledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST. </>}
          Regular payroll stops paying them from their last month; the final settlement pays the
          rest.
        </p>
        <div className="flex flex-wrap gap-2">
          {canSettle && (
            <Button
              size="sm"
              disabled={settle.isPending}
              onClick={() =>
                settle.mutate(undefined, {
                  onSuccess: (r) => router.push(`/hr/payroll?run=${r.id}`),
                  onError: (e) => toast.error(message(e)),
                })
              }
            >
              <FileText />{' '}
              {d.settlementRunId ? 'Open final settlement' : 'Work out final settlement'}
            </Button>
          )}
          {canEdit && !d.settlementRunId && (
            <>
              <Input
                aria-label="Why it is withdrawn"
                className="h-8 w-48"
                placeholder="Why withdrawn"
                value={why}
                onChange={(e) => setWhy(e.target.value)}
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={why.trim().length < 3 || cancel.isPending}
                onClick={() =>
                  cancel.mutate(
                    { reason: why.trim() },
                    {
                      onSuccess: () => toast.success('Exit withdrawn'),
                      onError: (e) => toast.error(message(e)),
                    },
                  )
                }
              >
                <Undo2 /> Withdraw resignation
              </Button>
            </>
          )}
        </div>
      </section>
    );

  if (!canEdit) return null;
  return (
    <section className="space-y-2 rounded-lg border p-3">
      {!open ? (
        <Button size="sm" variant="outline" onClick={() => { setDisableImmediately(false); setOpen(true); }}>
          <DoorOpen /> Start exit
        </Button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate(
              { resignedOn, lastWorkingDay: lastDay, reason: reason.trim(), noticeWaived: waived, disableImmediately },
              {
                onSuccess: () => {
                  toast.success('Exit started');
                  setOpen(false);
                },
                onError: (err) => toast.error(message(err)),
              },
            );
          }}
        >
          <p className="text-sm font-semibold">Start exit</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="ex-res" className="text-xs">
                Resigned on
              </Label>
              <Input
                id="ex-res"
                type="date"
                value={resignedOn}
                onChange={(e) => {
                  setResignedOn(e.target.value);
                  setLastDay(suggestedLastDay(e.target.value, d.noticeDays));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ex-lwd" className="text-xs">
                Last working day
              </Label>
              <Input
                id="ex-lwd"
                type="date"
                min={resignedOn}
                value={lastDay}
                onChange={(e) => setLastDay(e.target.value)}
              />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Notice due: {d.noticeDays} days (HR settings). A shorter stay is recovered in the
            settlement unless waived.
          </p>
          <div className="space-y-1">
            <Label htmlFor="ex-why" className="text-xs">
              Reason
            </Label>
            <Input
              id="ex-why"
              maxLength={300}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Moving to another city"
            />
          </div>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium">Login access</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="loginCutoff" checked={!disableImmediately} onChange={() => setDisableImmediately(false)} />
              Disable after the last working day (midnight IST)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="loginCutoff" checked={disableImmediately} onChange={() => setDisableImmediately(true)} />
              Disable immediately when saved
            </label>
            <p className="text-xs text-muted-foreground">This also ends access on signed-in devices.</p>
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={waived} onCheckedChange={setWaived} /> Waive the notice period
          </label>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={start.isPending || reason.trim().length < 2}>
              Start exit
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
