'use client';

import { Check, Plus, UserPlus, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { LeaveRequestDto, LeaveTypeDto } from '@vastu/contracts';
import { useDebounced } from '@/hooks/use-debounced';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useMyPermissions } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import {
  useAdjustLeave,
  useAskLeave,
  useCancelLeave,
  useDecideLeave,
  useGrantLeave,
  useGrantLeaveQuote,
  useLeaveQuote,
  useLeaveRequests,
  useLeaveSheet,
  useLeaveTypes,
  usePersonLeave,
} from '@/lib/api/hr-leave';
import { useEmployees } from '@/lib/api/hr';
import { useAuth } from '@/lib/auth';
import { businessDate, formatDay, relativeAge } from '@/lib/format';
import {
  daysLabel,
  describeRule,
  ENTRY_LABEL,
  rangeLabel,
  REQUEST_STATUS_LABEL,
} from '@/lib/hr-leave';
import { DEFAULT_EMPLOYEE_FILTERS, ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** `/hr/leave`: my balances and requests; leave to approve (leads, HR); everyone (HR). */
export function LeaveView() {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const canViewAll =
    user?.role === 'ADMIN' ||
    (perms.data?.leave.level !== 'NONE' && perms.data?.leave.scope === 'ALL');
  const inbox = useLeaveRequests('inbox', 'PENDING');
  const [asking, setAsking] = useState<'today' | 'regular' | null>(null);
  const [granting, setGranting] = useState(false);
  const tracked = user?.attendanceType !== null;
  if (!user) return null;
  const toApprove = inbox.data?.length ?? 0;

  return (
    <PageBody>
      <PageHeader
        title="Leave"
        description="Balances, asking for leave, approvals, and (for HR) adding leave for a person. Weekly offs and holidays inside a leave are free unless the leave type counts them."
        actions={
          <>
            {canViewAll && (
              <Button variant="outline" onClick={() => setGranting(true)}>
                <UserPlus /> Add leave
              </Button>
            )}
            {tracked && (
              <>
                <Button variant="outline" onClick={() => setAsking('today')}>Immediate leave</Button>
                <Button onClick={() => setAsking('regular')}>
                  <Plus /> Ask for leave
                </Button>
              </>
            )}
          </>
        }
      />
      <Tabs
        defaultValue={
          toApprove > 0 ? 'approve' : tracked ? 'mine' : canViewAll ? 'everyone' : 'mine'
        }
      >
        <TabsList>
          {tracked && <TabsTrigger value="mine">Mine</TabsTrigger>}
          {(toApprove > 0 || canViewAll || user.isLead) && (
            <TabsTrigger value="approve">
              To approve {toApprove > 0 && <Badge className="ml-1">{toApprove}</Badge>}
            </TabsTrigger>
          )}
          {canViewAll && <TabsTrigger value="everyone">Everyone</TabsTrigger>}
        </TabsList>
        {tracked && (
          <TabsContent value="mine" className="space-y-5 pt-3">
            <MyLeave userId={user.id} />
          </TabsContent>
        )}
        <TabsContent value="approve" className="pt-3">
          <ApproveList requests={inbox.data} pending={inbox.isPending} />
        </TabsContent>
        {canViewAll && (
          <TabsContent value="everyone" className="space-y-5 pt-3">
            <Everyone />
          </TabsContent>
        )}
      </Tabs>
      {granting && <GrantDialog onClose={() => setGranting(false)} />}
      {asking && <AskDialog userId={user.id} immediate={asking === 'today'} onClose={() => setAsking(null)} />}
    </PageBody>
  );
}

function MyLeave({ userId }: { userId: string }) {
  const q = usePersonLeave(userId);
  const mine = useLeaveRequests('mine');
  const cancel = useCancelLeave();
  if (q.isPending) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;

  return (
    <>
      {!d.joiningDate && (
        <p className="bg-warning-soft text-warning rounded-md p-3 text-sm">
          No joining date in your HR profile yet, so no leave has been earned. Ask HR to set it.
        </p>
      )}
      {d.onProbationUntil && (
        <p className="text-muted-foreground text-sm">
          On probation until {formatDay(d.onProbationUntil)}: some leave types open after it.
        </p>
      )}
      <section aria-label="Balances" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {d.balances.map((b) => (
          <div key={b.typeCode} className="bg-card shadow-card rounded-xl border p-4">
            <p className="text-muted-foreground text-xs font-medium">
              {b.name} <span className="font-mono">{b.typeCode}</span>
            </p>
            {b.tracked ? (
              <>
                <p className="tabular mt-1 text-2xl font-semibold">
                  {daysLabel(b.available ?? b.balance)}
                </p>
                <p className="text-muted-foreground text-xs">
                  available{b.pending > 0 && ` · ${daysLabel(b.pending)} waiting`} ·{' '}
                  {daysLabel(b.usedThisYear)} taken in {d.leaveYear.label}
                </p>
                <p className="text-muted-foreground mt-1 text-[0.6875rem]">{describeRule(b.rule)}</p>
              </>
            ) : (
              <>
                <p className="mt-1 text-lg font-semibold">{b.paid ? 'As needed' : 'Unpaid'}</p>
                <p className="text-muted-foreground text-xs">
                  No balance; {b.paid ? 'paid' : 'cut from salary'}.
                </p>
              </>
            )}
          </div>
        ))}
      </section>

      <section className="bg-card shadow-card rounded-xl border">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">My requests</h2>
        {mine.data?.length ? (
          <ul className="divide-y text-sm">
            {mine.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-medium">{r.typeName}</span> · {rangeLabel(r)} ·{' '}
                    {daysLabel(r.days)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {r.reason}
                    {r.decidedByName && ` · ${r.decidedByName}`}
                    {r.decisionNote && `: ${r.decisionNote}`}
                  </p>
                </div>
                <FlagBadges r={r} />
                <StatusBadge status={r.status} />
                {r.canCancel && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={cancel.isPending}
                    onClick={() =>
                      cancel.mutate(r.id, {
                        onSuccess: () => toast.success('Cancelled'),
                        onError: (e) => toast.error(message(e)),
                      })
                    }
                  >
                    Cancel
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground px-4 py-4 text-sm">No requests yet.</p>
        )}
      </section>

      <details className="bg-card shadow-card rounded-xl border">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
          History ({d.entries.length})
        </summary>
        <EntryList entries={d.entries} />
      </details>
    </>
  );
}

function EntryList({
  entries,
}: {
  entries: NonNullable<ReturnType<typeof usePersonLeave>['data']>['entries'];
}) {
  return (
    <ul className="divide-y border-t text-sm">
      {entries.map((e, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-2">
          <span className="tabular text-muted-foreground w-24 shrink-0 text-xs">
            {formatDay(e.date)}
          </span>
          <span className="w-12 font-mono text-xs">{e.typeCode}</span>
          <span className="min-w-0 flex-1">
            {ENTRY_LABEL[e.kind]}{' '}
            <span className="text-muted-foreground text-xs">
              · {e.note}
              {e.byName && ` · ${e.byName}`}
            </span>
          </span>
          <span className={cn('tabular font-medium', e.days < 0 ? 'text-danger' : 'text-success')}>
            {e.days > 0 ? '+' : ''}
            {daysLabel(e.days)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StatusBadge({ status }: { status: LeaveRequestDto['status'] }) {
  return (
    <Badge
      variant={status === 'APPROVED' ? 'default' : status === 'PENDING' ? 'secondary' : 'outline'}
    >
      {REQUEST_STATUS_LABEL[status]}
    </Badge>
  );
}

function FlagBadges({ r }: { r: Pick<LeaveRequestDto, 'byHr' | 'unpaid'> }) {
  return (
    <>
      {r.byHr && <Badge variant="outline">Added by HR</Badge>}
      {r.unpaid && <Badge variant="secondary">Unpaid</Badge>}
    </>
  );
}

function GrantDialog({ onClose }: { onClose: () => void }) {
  const types = useLeaveTypes();
  const grant = useGrantLeave();
  const [search, setSearch] = useState('');
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const people = useEmployees({ ...DEFAULT_EMPLOYEE_FILTERS, search: useDebounced(search.trim(), 300), active: true });
  const [typeCode, setTypeCode] = useState('');
  const [from, setFrom] = useState(businessDate());
  const [to, setTo] = useState(businessDate());
  const [halfDay, setHalfDay] = useState(false);
  const [pay, setPay] = useState<'paid' | 'unpaid'>('paid');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const active = (types.data ?? []).filter((t) => t.active);
  const type = active.find((t) => t.code === typeCode);
  const single = from === to;
  const body =
    person && type && from && to && to >= from
      ? {
          userId: person.id,
          typeCode,
          from,
          to,
          halfDay: halfDay && single,
          unpaid: pay === 'unpaid',
          reason: reason.trim() || 'quote',
        }
      : null;
  const quote = useGrantLeaveQuote(body);
  const noDays = !!quote.data && quote.data.days <= 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body) return setError('Pick a person, a leave type and the dates.');
    if (reason.trim().length < 3) return setError('Say why, in a few words.');
    if (quote.data?.problem) return setError(quote.data.problem);
    if (noDays) return setError('No days to add in these dates.');
    grant.mutate(
      { ...body, reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success(`Leave added for ${person!.name}`);
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !grant.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add leave for a person</DialogTitle>
            <DialogDescription>
              It is approved straight away and marked as added by HR.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="gr-find">Person</Label>
            {person ? (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span className="font-medium">{person.name}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPerson(null)}>
                  Change
                </Button>
              </div>
            ) : (
              <>
                <Input
                  id="gr-find"
                  placeholder="Search by name or phone"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <ul className="max-h-40 divide-y overflow-y-auto rounded-md border text-sm">
                  {(people.data?.items ?? []).map((u) => (
                    <li key={u.id}>
                      <button
                        type="button"
                        className="hover:bg-muted flex w-full items-center justify-between px-3 py-1.5 text-left"
                        onClick={() => setPerson({ id: u.id, name: u.name })}
                      >
                        <span>{u.name}</span>
                        <span className="text-muted-foreground text-xs">{ROLE_LABEL[u.role]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gr-type">Leave type</Label>
            <Select value={typeCode} onValueChange={setTypeCode}>
              <SelectTrigger id="gr-type">
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {active.map((t) => (
                  <SelectItem key={t.code} value={t.code}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="gr-from">From</Label>
              <Input
                id="gr-from"
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (to < e.target.value) setTo(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gr-to">To</Label>
              <Input
                id="gr-to"
                type="date"
                min={from}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          </div>
          {single && type?.halfDayAllowed && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={halfDay} onCheckedChange={setHalfDay} /> Half a day
            </label>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="gr-pay">Pay</Label>
            <Select value={pay} onValueChange={(v) => setPay(v as 'paid' | 'unpaid')}>
              <SelectTrigger id="gr-pay">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="paid">
                  {type ? `As the type says (${type.paid ? 'paid' : 'unpaid'})` : 'As the type says'}
                </SelectItem>
                <SelectItem value="unpaid">Unpaid (loss of pay, no balance used)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gr-reason">Why</Label>
            <Textarea
              id="gr-reason"
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Told us by phone, was unwell"
            />
          </div>
          {quote.data && body && (
            <p
              className={cn(
                'rounded-md px-3 py-2 text-sm',
                quote.data.problem || noDays ? 'bg-danger-soft text-danger' : 'bg-muted',
              )}
              aria-live="polite"
            >
              {quote.data.problem ??
                (noDays
                  ? 'No days to add in these dates.'
                  : `${daysLabel(quote.data.days)} of ${type!.name}${quote.data.availableAfter !== null && pay === 'paid' ? ` · ${daysLabel(quote.data.availableAfter)} left after` : ''}`)}
            </p>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={grant.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={grant.isPending || !body || !!quote.data?.problem || noDays}
            >
              {grant.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AskDialog({ userId, immediate, onClose }: { userId: string; immediate: boolean; onClose: () => void }) {
  const types = useLeaveTypes();
  const me = usePersonLeave(userId);
  const ask = useAskLeave();
  const available = (types.data ?? []).filter(
    (t) => t.active && me.data?.balances.some((b) => b.typeCode === t.code),
  );
  const [typeCode, setTypeCode] = useState('');
  const [from, setFrom] = useState(businessDate());
  const [to, setTo] = useState(businessDate());
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const type: LeaveTypeDto | undefined = available.find((t) => t.code === typeCode);
  const single = from === to;
  const body =
    type && from && to && to >= from
      ? { typeCode, from, to, halfDay: halfDay && single, reason: reason.trim() || 'quote' }
      : null;
  const quote = useLeaveQuote(body);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body) return setError('Pick a leave type and the dates.');
    if (reason.trim().length < 3) return setError('Say why, in a few words.');
    if (quote.data?.problem) return setError(quote.data.problem);
    ask.mutate(
      { ...body, reason: reason.trim() },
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
    <Dialog open onOpenChange={(o) => !o && !ask.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{immediate ? 'Immediate leave' : 'Ask for leave'}</DialogTitle>
            <DialogDescription>Your team lead or HR approves it.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="lv-type">Leave type</Label>
            <Select value={typeCode} onValueChange={setTypeCode}>
              <SelectTrigger id="lv-type">
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {available.map((t) => {
                  const b = me.data?.balances.find((x) => x.typeCode === t.code);
                  return (
                    <SelectItem key={t.code} value={t.code}>
                      {t.name}
                      {b?.tracked ? ` — ${daysLabel(b.available ?? b.balance)} available` : ''}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          {immediate ? (
            <p className="text-sm font-medium">Today only · {formatDay(from)}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lv-from">From</Label>
                <Input
                  id="lv-from"
                  type="date"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    if (to < e.target.value) setTo(e.target.value);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lv-to">To</Label>
                <Input
                  id="lv-to"
                  type="date"
                  min={from}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
            </div>
          )}
          {single && type?.halfDayAllowed && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={halfDay} onCheckedChange={setHalfDay} /> Half a day
            </label>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="lv-reason">Why</Label>
            <Textarea
              id="lv-reason"
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Sister's wedding in Malda"
            />
          </div>
          {quote.data && body && (
            <p
              className={cn(
                'rounded-md px-3 py-2 text-sm',
                quote.data.problem ? 'bg-danger-soft text-danger' : 'bg-muted',
              )}
              aria-live="polite"
            >
              {quote.data.problem ??
                `${daysLabel(quote.data.days)} of ${type!.name}${quote.data.availableAfter !== null ? ` · ${daysLabel(quote.data.availableAfter)} left after` : ''}`}
            </p>
          )}
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={ask.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={ask.isPending || !!quote.data?.problem}>
              {ask.isPending ? 'Sending…' : 'Send for approval'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ApproveList({
  requests,
  pending,
}: {
  requests: LeaveRequestDto[] | undefined;
  pending: boolean;
}) {
  const decide = useDecideLeave();
  const [rejecting, setRejecting] = useState<LeaveRequestDto | null>(null);
  const [note, setNote] = useState('');
  if (pending) return <Skeleton className="h-24 w-full rounded-xl" />;
  if (!requests?.length)
    return <p className="text-muted-foreground text-sm">Nothing waiting for you.</p>;
  const run = (r: LeaveRequestDto, decision: 'APPROVE' | 'REJECT', n: string | null) =>
    decide.mutate(
      { id: r.id, decision, note: n },
      {
        onSuccess: () => {
          toast.success(decision === 'APPROVE' ? `${r.userName}'s leave approved` : 'Rejected');
          setRejecting(null);
          setNote('');
        },
        onError: (e) => toast.error(message(e)),
      },
    );
  return (
    <section className="bg-card shadow-card rounded-xl border">
      <ul className="divide-y text-sm">
        {requests.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p>
                <span className="font-medium">{r.userName}</span> · {r.typeName} · {rangeLabel(r)} ·{' '}
                {daysLabel(r.days)}
              </p>
              <p className="text-muted-foreground text-xs">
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
              <DialogTitle>Reject {rejecting.userName}&apos;s leave?</DialogTitle>
              <DialogDescription>They will see your note.</DialogDescription>
            </DialogHeader>
            <Textarea
              aria-label="Note"
              rows={3}
              maxLength={300}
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

function Everyone() {
  const sheet = useLeaveSheet(true);
  const all = useLeaveRequests('all', undefined, true);
  const [adjusting, setAdjusting] = useState<{ userId: string; name: string } | null>(null);
  const [viewing, setViewing] = useState<{ userId: string; name: string } | null>(null);
  if (sheet.isPending) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (sheet.isError) return <ErrorState error={sheet.error} onRetry={() => sheet.refetch()} />;
  const s = sheet.data;
  return (
    <>
      <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead>Joined</TableHead>
              {s.types.map((t) => (
                <TableHead key={t.code} className="text-right" title={t.name}>
                  {t.code}
                </TableHead>
              ))}
              <TableHead className="sr-only">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.rows.map((r) => (
              <TableRow key={r.userId}>
                <TableCell>
                  <button
                    type="button"
                    className="font-medium hover:underline"
                    onClick={() => setViewing({ userId: r.userId, name: r.name })}
                  >
                    {r.name}
                  </button>
                </TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {r.joiningDate ? formatDay(r.joiningDate) : 'Not set'}
                </TableCell>
                {s.types.map((t) => (
                  <TableCell key={t.code} className="tabular text-right">
                    {r.balances[t.code] === undefined ? '—' : r.balances[t.code]}
                  </TableCell>
                ))}
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAdjusting({ userId: r.userId, name: r.name })}
                  >
                    <SlidersHorizontal /> Adjust
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <section className="bg-card shadow-card rounded-xl border">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Recent requests</h2>
        <ul className="divide-y text-sm">
          {(all.data ?? []).slice(0, 30).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.userName}</span> · {r.typeName} · {rangeLabel(r)} ·{' '}
                {daysLabel(r.days)}
              </span>
              <FlagBadges r={r} />
              <StatusBadge status={r.status} />
            </li>
          ))}
        </ul>
      </section>
      {adjusting && (
        <AdjustDialog person={adjusting} types={s.types} onClose={() => setAdjusting(null)} />
      )}
      {viewing && <PersonHistory person={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function PersonHistory({
  person,
  onClose,
}: {
  person: { userId: string; name: string };
  onClose: () => void;
}) {
  const q = usePersonLeave(person.userId);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{person.name}&apos;s leave</DialogTitle>
          <DialogDescription>
            {q.data
              ? q.data.balances
                  .filter((b) => b.tracked)
                  .map((b) => `${b.typeCode} ${b.balance}`)
                  .join(' · ')
              : 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {q.data && <EntryList entries={q.data.entries} />}
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({
  person,
  types,
  onClose,
}: {
  person: { userId: string; name: string };
  types: Array<{ code: string; name: string }>;
  onClose: () => void;
}) {
  const adjust = useAdjustLeave();
  const [typeCode, setTypeCode] = useState(types[0]?.code ?? '');
  const [days, setDays] = useState('');
  const [date, setDate] = useState(businessDate());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(days);
    if (!Number.isFinite(n) || n === 0 || !Number.isInteger(n * 4))
      return setError('Enter days to add (e.g. 2 or 1.5) or take away (e.g. -1).');
    if (note.trim().length < 3) return setError('Say why; it shows in their history.');
    adjust.mutate(
      { userId: person.userId, typeCode, days: n, date, note: note.trim() },
      {
        onSuccess: () => {
          toast.success('Balance changed');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !adjust.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Adjust {person.name}&apos;s balance</DialogTitle>
            <DialogDescription>
              For opening balances when moving to this system, or a correction. It is recorded with
              your name.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="adj-type">Type</Label>
              <Select value={typeCode} onValueChange={setTypeCode}>
                <SelectTrigger id="adj-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {types.map((t) => (
                    <SelectItem key={t.code} value={t.code}>
                      {t.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-days">Days (+/−)</Label>
              <Input
                id="adj-days"
                inputMode="decimal"
                className="tabular"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                placeholder="2.5"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-date">On</Label>
              <Input
                id="adj-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adj-note">Why</Label>
            <Input
              id="adj-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Opening balance from the old register"
            />
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={adjust.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={adjust.isPending}>
              {adjust.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
