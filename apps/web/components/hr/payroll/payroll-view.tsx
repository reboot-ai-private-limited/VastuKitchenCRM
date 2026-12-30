'use client';

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto, PayslipDto } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Stepper } from '@/components/common/stepper';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useMyPermissions } from '@/lib/api/access';
import { useOvertimeSheet, useRegularizations } from '@/lib/api/hr-attendance';
import { useLeaveRequests } from '@/lib/api/hr-leave';
import { defaultStep, isFinal, isPayrollStep, PAYROLL_STEPS, stepStates, type PayrollStepId } from '@/lib/hr-payroll-steps';
import { FinalizeStep } from './finalize-step';
import { RunTable } from './run-table';
import { ApiError } from '@/lib/api/client';
import {
  downloadPayrollExport,
  EXPORTS,
  useAddAdjustment,
  useCreatePayrollRun,
  useMarkPaid,
  usePayrollRun,
  usePayrollRuns,
  useRecalculateRun,
  useRemoveAdjustment,
  useSetLoanRecovery,
  useReopenPerson,
  useReopenRun,
} from '@/lib/api/hr-payroll';
import { useAuth } from '@/lib/auth';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import { currentMonth, monthLabel, shiftMonth } from '@/lib/hr';
import { rupeesOf } from '@/lib/hr-salary';
import { SalaryView } from '../salary-view';
import { PayslipDocument } from './payslip-document';
import { LoansOverview, LoansSheet } from './loans';
import { DayTableSection } from './day-table';
import { OvertimePanel } from './overtime-panel';
import { PayslipEmails } from './payslip-emails';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
const STATUS: Record<
  PayrollRunDetailDto['status'],
  { label: string; variant: 'secondary' | 'default' | 'outline' }
> = {
  DRAFT: { label: 'Draft', variant: 'secondary' },
  FINALIZED: { label: 'Finalized', variant: 'default' },
  PAID: { label: 'Paid', variant: 'outline' },
};

/** `/hr/payroll`: payroll runs. `?run=<id>` opens one; `?legacy=1` shows the old salary sheets. */
export function PayrollView() {
  const params = useSearchParams();
  const perms = useMyPermissions();
  const { user } = useAuth();
  const canEdit = user?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';
  if (params.get('legacy')) return <SalaryView />;
  const run = params.get('run');
  return run ? (
    <RunDetail id={run} canEdit={canEdit} isAdmin={user?.role === 'ADMIN'} />
  ) : (
    <RunList canEdit={canEdit} />
  );
}

function RunList({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const q = usePayrollRuns();
  const create = useCreatePayrollRun();
  const [month, setMonth] = useState(shiftMonth(currentMonth(), -1));
  const months = Array.from({ length: 13 }, (_, i) => shiftMonth(currentMonth(), -i));
  const [loanOf, setLoanOf] = useState<{ userId: string; name: string } | null>(null);
  const taken = new Set((q.data ?? []).filter((r) => r.kind === 'REGULAR').map((r) => r.month));
  // The month being worked on: the newest draft, else the newest run.
  const focus = (q.data ?? []).find((r) => r.status === 'DRAFT') ?? (q.data ?? [])[0];

  return (
    <PageBody>
      <PageHeader
        title="Payroll"
        description="Each month: work it out from attendance, leave and salaries, check it, finalize it, pay it."
        actions={
          canEdit && (
            <div className="flex items-center gap-2">
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger aria-label="Month" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {months.map((m) => (
                    <SelectItem key={m} value={m} disabled={taken.has(m)}>
                      {monthLabel(m)}
                      {taken.has(m) ? ' (done)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                disabled={create.isPending || taken.has(month)}
                onClick={() =>
                  create.mutate(month, {
                    onSuccess: (r) => router.push(`/hr/payroll?run=${r.id}`),
                    onError: (e) => toast.error(message(e)),
                  })
                }
              >
                <Plus /> {create.isPending ? 'Working it out…' : 'Run payroll'}
              </Button>
            </div>
          )
        }
      />
      {focus && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Employees" value={focus.totals.people} />
          <StatCard label={focus.status === 'DRAFT' ? 'Draft payroll' : 'Latest payroll'} value={monthLabel(focus.month)} href={`/hr/payroll?run=${focus.id}`} />
          <StatCard label="Exceptions" value={focus.totals.warnings} />
        </div>
      )}
      {focus?.status === 'DRAFT' && (
        <div>
          <Button asChild>
            <Link href={`/hr/payroll?run=${focus.id}`}>
              Continue {monthLabel(focus.month)} payroll <ArrowRight />
            </Link>
          </Button>
        </div>
      )}
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <div className="bg-card rounded-xl border p-6 text-sm">
          <p className="font-medium">No payroll runs yet.</p>
          <p className="text-muted-foreground mt-1">
            Pick a month and run payroll. Nothing is paid or shown to staff until you finalize it.
          </p>
        </div>
      ) : (
        <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                <TableHead className="text-right">To check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((r) => (
                <TableRow
                  key={r.id}
                  className="cursor-pointer"
                  onClick={() => router.push(`/hr/payroll?run=${r.id}`)}
                >
                  <TableCell>
                    <Link href={`/hr/payroll?run=${r.id}`} className="font-medium hover:underline">
                      {monthLabel(r.month)}
                    </Link>
                    {r.kind === 'SETTLEMENT' && (
                      <span className="text-muted-foreground block text-xs">
                        Final settlement · {r.subject?.name}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                  </TableCell>
                  <TableCell className="tabular text-right">{r.totals.people}</TableCell>
                  <TableCell className="tabular text-right">{rupeesOf(r.totals.gross)}</TableCell>
                  <TableCell className="tabular text-right font-semibold">
                    {rupeesOf(r.totals.net)}
                  </TableCell>
                  <TableCell className="tabular text-right">{r.totals.warnings || '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Loans and advances being recovered</h2>
        <LoansOverview onOpen={setLoanOf} />
      </section>
      {loanOf && <LoansSheet person={loanOf} canEdit={canEdit} onClose={() => setLoanOf(null)} />}
      <p className="text-muted-foreground text-xs">
        Months before payroll runs:{' '}
        <Link className="underline" href="/hr/payroll?legacy=1">
          old salary sheets
        </Link>
        .
      </p>
    </PageBody>
  );
}

function RunDetail({ id, canEdit, isAdmin }: { id: string; canEdit: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const search = useSearchParams();
  const q = usePayrollRun(id);
  const recalc = useRecalculateRun(id);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: 'reopen'; userId: string | null } | { kind: 'paid'; userIds: string[] | null } | null
  >(null);
  const attention = usePrepareChecks(q.data?.month ?? null);
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  const draft = r.status === 'DRAFT';
  const slip = r.payslips.find((p) => p.userId === open) ?? null;
  const stepParam = search.get('step');
  const step: PayrollStepId = isPayrollStep(stepParam) ? stepParam : defaultStep(r.status);
  const states = stepStates(step, r.status);
  const goStep = (s: PayrollStepId) => router.replace(`/hr/payroll?run=${r.id}&step=${s}`, { scroll: false });

  const recalcButton = canEdit && draft && (
    <Button
      variant="outline"
      disabled={recalc.isPending}
      onClick={() =>
        recalc.mutate(undefined, {
          onSuccess: () => toast.success('Worked out again'),
          onError: (e) => toast.error(message(e)),
        })
      }
    >
      <RefreshCw /> {recalc.isPending ? 'Working…' : 'Recalculate'}
    </Button>
  );

  return (
    <PageBody>
      <div>
        <Link
          href="/hr/payroll"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> All payroll runs
        </Link>
        <PageHeader
          className="mt-1"
          title={
            r.kind === 'SETTLEMENT'
              ? `Final settlement · ${r.subject?.name ?? ''}`
              : `Payroll · ${monthLabel(r.month)}`
          }
          description={
            r.kind === 'SETTLEMENT' && r.status !== 'PAID'
              ? r.status === 'DRAFT' ? 'Review pay, leave and deductions before finalizing.' : 'Finalized settlement awaiting payment.'
              : r.status === 'DRAFT'
              ? 'Draft: check each person, then finalize. A person sees their payslip once theirs is finalized.'
              : r.status === 'FINALIZED'
                ? `Finalized ${r.finalizedAt ? formatDate(r.finalizedAt) : ''}${r.finalizedByName ? ` by ${r.finalizedByName}` : ''}. Everyone's days, leave and overtime for the month are locked.`
                : `Paid on ${r.paidOn ? formatDay(r.paidOn) : ''}${r.paymentRef ? ` · ${r.paymentRef}` : ''}.`
          }
          actions={
            <>
              <Badge variant={STATUS[r.status].variant}>
                {STATUS[r.status].label}
                {r.revision > 1 ? ` · revision ${r.revision}` : ''}
              </Badge>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline">
                    <Download /> Files
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {EXPORTS.map((e) => (
                    <DropdownMenuItem
                      key={e.kind}
                      onSelect={() =>
                        downloadPayrollExport(r.id, r.month, e).catch((err) =>
                          toast.error(message(err)),
                        )
                      }
                    >
                      {e.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
      </div>

      <Stepper
        variant="tabs"
        steps={PAYROLL_STEPS.map((s) => ({ id: s.id, label: s.label, state: states[s.id] }))}
        onPick={(sid) => goStep(sid as PayrollStepId)}
      />

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="People" value={String(r.totals.people)} />
        <Stat label="Gross" value={rupeesOf(r.totals.gross)} />
        <Stat label="Net pay" value={rupeesOf(r.totals.net)} strong />
        <Stat label="Employer contributions" value={rupeesOf(r.totals.employer)} />
      </section>

      {step === 'run' && (
        <RunTable
          run={r}
          attention={attention}
          recalc={recalcButton}
          canEdit={canEdit}
          onOpen={setOpen}
          onNext={() => goStep('finalize')}
        />
      )}

      {step === 'finalize' && (
        <FinalizeStep
          run={r}
          canEdit={canEdit}
          isAdmin={isAdmin}
          onOpen={setOpen}
          onPaid={(ids) => setDialog({ kind: 'paid', userIds: ids })}
          onReopen={(userId) => setDialog({ kind: 'reopen', userId })}
          onBack={() => goStep('run')}
        />
      )}

      {r.payslips.some(isFinal) && <PayslipEmails runId={r.id} canEdit={canEdit} />}

      {slip && (
        <PayslipSheet run={r} p={slip} canEdit={canEdit && !isFinal(slip)} onClose={() => setOpen(null)} />
      )}
      {dialog?.kind === 'reopen' && (
        <ReopenDialog settlement={r.kind === 'SETTLEMENT'} id={r.id} userId={dialog.userId} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'paid' && (
        <PaidDialog id={r.id} userIds={dialog.userIds} onClose={() => setDialog(null)} />
      )}
    </PageBody>
  );
}

/** What is still open elsewhere in HR that this month's figures depend on. */
function usePrepareChecks(month: string | null) {
  const corrections = useRegularizations('inbox', 'PENDING');
  const leave = useLeaveRequests('inbox', 'PENDING');
  const overtime = useOvertimeSheet(month ?? currentMonth());
  return {
    corrections: corrections.data?.length ?? 0,
    leave: leave.data?.length ?? 0,
    overtimePeople: month ? (overtime.data?.rows.length ?? 0) : 0,
    loading: corrections.isPending || leave.isPending,
  };
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="bg-card shadow-card rounded-xl border p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className={strong ? 'tabular text-xl font-bold' : 'tabular text-lg font-semibold'}>
        {value}
      </p>
    </div>
  );
}

function PayslipSheet({
  run,
  p,
  canEdit,
  onClose,
}: {
  run: PayrollRunDetailDto;
  p: PayslipDto;
  canEdit: boolean;
  onClose: () => void;
}) {
  const add = useAddAdjustment(run.id, p.userId);
  const remove = useRemoveAdjustment(run.id, p.userId);
  const setLoan = useSetLoanRecovery(run.id, p.userId);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount.replace(/,/g, ''));
    if (!label.trim() || !(n > 0)) return toast.error('Give it a name and an amount.');
    add.mutate(
      { label: label.trim(), kind, amount: n, note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success('Added');
          setLabel('');
          setAmount('');
          setNote('');
        },
        onError: (err) => toast.error(message(err)),
      },
    );
  }
  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {p.name}
              {p.status !== 'DRAFT' && <Badge variant="secondary">{p.status === 'PAID' ? 'Paid' : 'Finalized'}</Badge>}
            </DialogTitle>
            <DialogDescription>
              {monthLabel(p.month)} · {p.factorExplain}
              {p.ctcAnnual ? ` · CTC ₹${p.ctcAnnual.toLocaleString('en-IN')} a year` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="Paid working days" value={`${Math.max(0, p.days.workingDays - p.days.lopDays)} of ${p.days.workingDays}`} />
            <Stat label="Loss of pay" value={String(p.days.lopDays)} />
            <Stat label="Gross" value={rupeesOf(p.totals.gross)} />
            <Stat label="Deductions" value={rupeesOf(p.totals.deductions)} />
            <Stat label="Net pay" value={rupeesOf(p.totals.net)} strong />
          </div>
          {p.warnings.length > 0 && (
            <ul className="bg-warning-soft text-warning space-y-1 rounded-md p-3 text-xs">
              {p.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          )}
          {!canEdit && p.status !== 'DRAFT' && (
            <p className="text-muted-foreground text-xs">This payslip is finalized, so it is read-only. An Admin can reopen it.</p>
          )}
          <DayTableSection
            key={`${p.id}-${p.totals.net}-${p.dayRows.filter((r) => r.edited).length}`}
            run={run}
            p={p}
            canEdit={canEdit}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-4">
              <OvertimePanel
                key={`${p.id}-${p.totals.net}-${p.overtime?.carry?.minutes ?? 0}-${p.overtime?.duePaid?.minutes ?? 0}`}
                run={run}
                p={p}
                canEdit={canEdit}
              />
              {canEdit && (
            <form onSubmit={submit} className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-semibold">Add a one-time amount</p>
              <div className="grid gap-2 sm:grid-cols-[1fr_9rem_8rem]">
                <Input
                  aria-label="What"
                  maxLength={60}
                  placeholder="Diwali bonus / Advance recovery"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
                <Select value={kind} onValueChange={(v) => setKind(v as 'EARNING' | 'DEDUCTION')}>
                  <SelectTrigger aria-label="Kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EARNING">Pay extra</SelectItem>
                    <SelectItem value="DEDUCTION">Take off</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  aria-label="Amount (₹)"
                  inputMode="decimal"
                  className="tabular"
                  placeholder="₹"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <Input
                aria-label="Note"
                maxLength={200}
                placeholder="Note (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                One-time amounts do not change EPF, ESI or professional tax.
              </p>
              <Button type="submit" size="sm" disabled={add.isPending}>
                Add
              </Button>
            </form>
          )}
            </div>
            <div className="min-w-0 space-y-4">
              <section className="space-y-1 rounded-lg border p-3 text-sm" aria-label="Earnings and deductions">
                <h3 className="font-semibold">Earnings and deductions</h3>
                {p.lines
                  .filter((l) => l.kind !== 'EMPLOYER_CONTRIBUTION' && l.amount > 0)
                  .map((l) => (
                    <div key={l.code} className="flex justify-between gap-2">
                      <span>{l.name}</span>
                      <span className="tabular">
                        {l.kind === 'DEDUCTION' ? '− ' : ''}
                        {rupeesOf(l.amount)}
                      </span>
                    </div>
                  ))}
              </section>
              {p.adjustments.length > 0 && (
            <section className="space-y-1 text-sm">
              <h3 className="font-semibold">One-time amounts</h3>
              {p.adjustments.map((a) => (
                <div key={a.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    {a.label}{' '}
                    <span className="text-muted-foreground text-xs">
                      {a.loan ? `· balance ${rupeesOf(a.loan.balance)}${a.loan.overridden ? ' · set by HR' : ''}` : a.auto ? '· from the records' : a.byName ? `· by ${a.byName}` : ''}
                      {a.note ? ` · ${a.note}` : ''}
                    </span>
                  </span>
                  <span className="tabular">
                    {a.kind === 'DEDUCTION' ? '− ' : '+ '}
                    {rupeesOf(a.amount)}
                  </span>
                  {canEdit && a.loan && (
                    <LoanAmount
                      key={`${a.id}-${a.amount}`}
                      a={a}
                      pending={setLoan.isPending}
                      onSave={(rupees) =>
                        setLoan.mutate(
                          { adjustmentId: a.id, body: { amount: rupees, note: null } },
                          { onError: (e) => toast.error(message(e)) },
                        )
                      }
                    />
                  )}
                  {canEdit && !a.auto && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${a.label}`}
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate(a.id, { onError: (e) => toast.error(message(e)) })
                      }
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              ))}
            </section>
          )}
              <details className="text-xs">
            <summary className="text-muted-foreground cursor-pointer">
              How each line was worked out
            </summary>
            <ul className="mt-2 space-y-1">
              {p.lines.map((l) => (
                <li key={l.code}>
                  <span className="font-medium">{l.name}</span>: {l.explain}
                </li>
              ))}
            </ul>
          </details>
              <details className="text-xs">
                <summary className="text-muted-foreground cursor-pointer">Payslip as staff see it</summary>
                <PayslipDocument p={p} preview className="mt-2 p-4" />
              </details>
              <Button variant="outline" onClick={() => window.print()}>
                <Printer /> Print payslip
              </Button>
            </div>
          </div>

        </DialogContent>
      </Dialog>
      {/* What the printer gets: the payslip alone, outside the dialog. */}
      <div className="hidden print:block">
        <PayslipDocument p={p} />
      </div>
    </>
  );
}

function ReopenDialog({ settlement, id, userId, onClose }: { settlement: boolean; id: string; userId: string | null; onClose: () => void }) {
  const reopenAll = useReopenRun(id);
  const reopenOne = useReopenPerson(id);
  const reopen = {
    isPending: reopenAll.isPending || reopenOne.isPending,
    mutate: (reason: string, o: { onSuccess: () => void; onError: (e: Error) => void }) =>
      userId ? reopenOne.mutate({ userId, reason }, o) : reopenAll.mutate(reason, o),
  };
  const [reason, setReason] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && !reopen.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{settlement ? 'Reopen this settlement?' : userId ? 'Reopen this payslip?' : 'Reopen this payroll?'}</DialogTitle>
          <DialogDescription>
            {settlement
              ? 'The settlement returns to draft. Leave payouts and expense claims are released for review. The employee stays exited and login stays disabled.'
              : 'The payroll returns to draft and the affected payslips are hidden until finalized again.'}
            {' '}The reason is kept in the history.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Reason"
          rows={3}
          maxLength={300}
          placeholder="Why"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={reason.trim().length < 5 || reopen.isPending}
            onClick={() =>
              reopen.mutate(reason.trim(), {
                onSuccess: () => {
                  toast.success('Reopened');
                  onClose();
                },
                onError: (e) => toast.error(message(e)),
              })
            }
          >
            Reopen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaidDialog({ id, userIds, onClose }: { id: string; userIds: string[] | null; onClose: () => void }) {
  const paid = useMarkPaid(id);
  const [paidOn, setPaidOn] = useState(businessDate());
  const [reference, setReference] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && !paid.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{userIds ? `Mark ${userIds.length} paid` : 'Mark all finalized salaries paid'}</DialogTitle>
          <DialogDescription>
            A paid payslip cannot be reopened; later corrections go in as one-time amounts in a
            coming month.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="paid-on">Paid on</Label>
            <Input
              id="paid-on"
              type="date"
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="paid-ref">Bank reference (optional)</Label>
            <Input
              id="paid-ref"
              maxLength={80}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="NEFT batch 42"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={paid.isPending || !paidOn}
            onClick={() =>
              paid.mutate(
                { paidOn, reference: reference.trim() || null, ...(userIds ? { userIds } : {}) },
                {
                  onSuccess: () => {
                    toast.success('Marked paid');
                    onClose();
                  },
                  onError: (e) => toast.error(message(e)),
                },
              )
            }
          >
            <CheckCircle2 /> Mark paid
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** HR edits how much of a loan or advance is taken this month (never above the balance or what the pay can carry). */
function LoanAmount({ a, pending, onSave }: { a: PayslipDto['adjustments'][number]; pending: boolean; onSave: (rupees: number) => void }) {
  const [v, setV] = useState(String(a.amount / 100));
  const max = (a.loan?.max ?? 0) / 100;
  const n = Number(v.replace(/,/g, ''));
  const dirty = Number.isFinite(n) && Math.round(n * 100) !== a.amount;
  return (
    <span className="flex items-center gap-1">
      <Input
        aria-label={`${a.label} this month`}
        inputMode="decimal"
        className="tabular h-8 w-24 text-right"
        value={v}
        onChange={(e) => setV(e.target.value)}
      />
      {dirty && (
        <Button
          size="sm"
          disabled={pending || !(n >= 0) || n > max}
          title={n > max ? `At most ₹${max.toLocaleString('en-IN')} this month` : undefined}
          onClick={() => onSave(n)}
        >
          Set
        </Button>
      )}
    </span>
  );
}
