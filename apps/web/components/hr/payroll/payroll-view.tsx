'use client';

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto, PayslipDto } from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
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
import { defaultStep, isPayrollStep, PAYROLL_STEPS, payrollChecks, stepStates, type PayrollStepId } from '@/lib/hr-payroll-steps';
import { ApiError } from '@/lib/api/client';
import {
  downloadPayrollExport,
  EXPORTS,
  useAddAdjustment,
  useCreatePayrollRun,
  useFinalizeRun,
  useMarkPaid,
  usePayrollRun,
  usePayrollRuns,
  useRecalculateRun,
  useRemoveAdjustment,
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
  const finalize = useFinalizeRun(id);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'reopen' | 'paid' | null>(null);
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
  const idx = PAYROLL_STEPS.findIndex((x) => x.id === step);
  const nextStep = PAYROLL_STEPS[idx + 1]?.id;
  const prevStep = PAYROLL_STEPS[idx - 1]?.id;
  const checks = payrollChecks(r);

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
            r.status === 'DRAFT'
              ? 'Draft: work through the steps. Staff see nothing until you finalize.'
              : r.status === 'FINALIZED'
                ? `Finalized ${r.finalizedAt ? formatDate(r.finalizedAt) : ''}${r.finalizedByName ? ` by ${r.finalizedByName}` : ''}. Its attendance and leave are locked.`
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

      {step === 'prepare' && (
        <PrepareStep run={r} checks={checks} attention={attention} recalc={recalcButton} />
      )}

      {step === 'adjust' && (
        <section className="space-y-3">
          <p className="text-muted-foreground text-sm">
            One-time amounts for this month: incentives, bonus, arrears, loan recovery, reimbursements.
            Open a person to add one.
          </p>
          <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Adjustments</TableHead>
                  <TableHead className="w-px" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.payslips.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {p.adjustments.length === 0
                        ? '—'
                        : p.adjustments
                            .map((a) => `${a.label} ${a.kind === 'DEDUCTION' ? '−' : '+'}${rupeesOf(Math.abs(a.amount))}`)
                            .join(' · ')}
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="sm" onClick={() => setOpen(p.userId)}>
                        {canEdit && draft ? (
                          <>
                            <Plus /> Add / edit
                          </>
                        ) : (
                          'View'
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {step === 'review' && (
        <>
          {(r.notes.length > 0 || r.skipped.length > 0) && (
            <section className="bg-warning-soft text-warning space-y-1 rounded-xl p-4 text-sm">
              {r.notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
              {r.skipped.length > 0 && (
                <p>
                  Not paid: {r.skipped.map((s) => `${s.name} (${s.reason.toLowerCase()})`).join('; ')}.
                </p>
              )}
            </section>
          )}
          <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead className="text-right">Paid days</TableHead>
                  <TableHead className="text-right">Loss of pay</TableHead>
                  <TableHead className="text-right">Gross</TableHead>
                  <TableHead className="text-right">Deductions</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                  <TableHead>To check</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.payslips.map((p) => (
                  <TableRow key={p.id} className="cursor-pointer" onClick={() => setOpen(p.userId)}>
                    <TableCell>
                      <button type="button" className="font-medium hover:underline">
                        {p.name}
                      </button>
                      <span className="text-muted-foreground block text-xs">
                        {p.templateName ??
                          (p.basis === 'DAILY'
                            ? 'Daily wage'
                            : p.basis === 'MONTHLY_FLAT'
                              ? 'Flat monthly'
                              : 'Fixed salary')}
                      </span>
                    </TableCell>
                    <TableCell className="tabular text-right">{p.days.paidDays}</TableCell>
                    <TableCell className="tabular text-right">{p.days.lopDays || '—'}</TableCell>
                    <TableCell className="tabular text-right">{rupeesOf(p.totals.gross)}</TableCell>
                    <TableCell className="tabular text-right">{rupeesOf(p.totals.deductions)}</TableCell>
                    <TableCell className="tabular text-right font-semibold">{rupeesOf(p.totals.net)}</TableCell>
                    <TableCell>
                      {p.warnings.length > 0 && (
                        <span
                          className="text-warning inline-flex items-center gap-1 text-xs"
                          title={p.warnings.map((w) => w.message).join('\n')}
                        >
                          <TriangleAlert className="size-3.5" /> {p.warnings.length}
                        </span>
                      )}
                      {p.adjustments.length > 0 && (
                        <Badge variant="outline" className="ml-1">
                          {p.adjustments.length} extra
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {step === 'pay' && (
        <section className="bg-card shadow-card space-y-4 rounded-xl border p-4">
          <ol className="space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="text-primary size-4" aria-hidden /> Worked out
              {checks.warnings > 0 && (
                <span className="text-warning text-xs">· {checks.warnings} to check in Review</span>
              )}
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2
                className={r.status === 'DRAFT' ? 'text-muted-foreground size-4' : 'text-primary size-4'}
                aria-hidden
              />{' '}
              Finalized: payslips visible to staff, the month locked
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2
                className={r.status === 'PAID' ? 'text-primary size-4' : 'text-muted-foreground size-4'}
                aria-hidden
              />{' '}
              Paid{r.paidOn ? ` on ${formatDay(r.paidOn)}` : ''}
            </li>
          </ol>
          <div className="flex flex-wrap gap-2">
            {canEdit && draft && (
              <ConfirmButton
                title={`Finalize ${monthLabel(r.month)}?`}
                description="Payslips become visible to staff, and the month's attendance, leave and holidays are locked. Only an Admin can reopen it."
                confirmLabel="Finalize"
                onConfirm={() =>
                  finalize.mutate(undefined, {
                    onSuccess: () => toast.success('Finalized'),
                    onError: (e) => toast.error(message(e)),
                  })
                }
              >
                <Button disabled={finalize.isPending}>
                  <Lock /> Finalize
                </Button>
              </ConfirmButton>
            )}
            {canEdit && r.status === 'FINALIZED' && (
              <Button onClick={() => setDialog('paid')}>
                <Wallet /> Mark paid
              </Button>
            )}
            {isAdmin && r.status === 'FINALIZED' && r.kind === 'REGULAR' && (
              <Button variant="ghost" onClick={() => setDialog('reopen')}>
                <RotateCcw /> Reopen
              </Button>
            )}
          </div>
          <details className="text-sm">
            <summary className="text-muted-foreground cursor-pointer">History</summary>
            <ul className="mt-2 space-y-1">
              {r.history.map((h, i) => (
                <li key={i}>
                  {formatDate(h.at)} · {h.action}
                  {h.byName && ` by ${h.byName}`}
                  {h.note && ` — ${h.note}`}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <div className="flex justify-between">
        {prevStep ? (
          <Button variant="ghost" onClick={() => goStep(prevStep)}>
            ← Back
          </Button>
        ) : (
          <span />
        )}
        {nextStep && (
          <Button onClick={() => goStep(nextStep)}>
            Continue to {PAYROLL_STEPS[idx + 1]!.label.toLowerCase()} →
          </Button>
        )}
      </div>

      {slip && (
        <PayslipSheet run={r} p={slip} canEdit={canEdit && draft} onClose={() => setOpen(null)} />
      )}
      {dialog === 'reopen' && <ReopenDialog id={r.id} onClose={() => setDialog(null)} />}
      {dialog === 'paid' && <PaidDialog id={r.id} onClose={() => setDialog(null)} />}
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

function PrepareStep({
  run,
  checks,
  attention,
  recalc,
}: {
  run: PayrollRunDetailDto;
  checks: ReturnType<typeof payrollChecks>;
  attention: ReturnType<typeof usePrepareChecks>;
  recalc: React.ReactNode;
}) {
  const rows: Array<{ ok: boolean; text: string; to?: string; fix?: string }> = [
    {
      ok: attention.corrections === 0,
      text: attention.corrections === 0 ? 'No attendance corrections waiting' : `${attention.corrections} attendance corrections waiting`,
      to: '/hr/attendance?tab=corrections',
      fix: 'Open',
    },
    {
      ok: attention.leave === 0,
      text: attention.leave === 0 ? 'No leave requests waiting' : `${attention.leave} leave requests waiting`,
      to: '/hr/leave',
      fix: 'Open',
    },
    {
      ok: attention.overtimePeople === 0,
      text: attention.overtimePeople === 0 ? 'No overtime this month' : `${attention.overtimePeople} people have overtime to look at`,
      to: '/hr/overtime',
      fix: 'Open',
    },
    {
      ok: checks.warnings === 0 && checks.skipped === 0,
      text:
        checks.warnings === 0 && checks.skipped === 0
          ? 'No warnings on the payslips'
          : `${checks.warnings} warnings and ${checks.skipped} people not paid; see Review`,
    },
  ];
  return (
    <section className="bg-card shadow-card space-y-3 rounded-xl border p-4">
      <p className="text-muted-foreground text-sm">
        Settle what the figures depend on for {monthLabel(run.month)}, then recalculate so the payslips pick it up.
      </p>
      <ul className="divide-y text-sm">
        {rows.map((c) => (
          <li key={c.text} className="flex items-center gap-3 py-2.5">
            {c.ok ? (
              <CheckCircle2 className="text-primary size-4 shrink-0" aria-hidden />
            ) : (
              <TriangleAlert className="text-warning size-4 shrink-0" aria-hidden />
            )}
            <span className="flex-1">{c.text}</span>
            {!c.ok && c.to && (
              <Button variant="ghost" size="sm" asChild>
                <Link href={c.to}>{c.fix}</Link>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {recalc && <div>{recalc}</div>}
    </section>
  );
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
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{p.name}</DialogTitle>
            <DialogDescription>
              {monthLabel(p.month)} · {p.factorExplain}
              {p.ctcAnnual ? ` · CTC ₹${p.ctcAnnual.toLocaleString('en-IN')} a year` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-4">
          {p.warnings.length > 0 && (
            <ul className="bg-warning-soft text-warning space-y-1 rounded-md p-3 text-xs">
              {p.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          )}
              <PayslipDocument p={p} preview className="p-4 sm:p-5" />
            </div>
            <div className="min-w-0 space-y-4">
          <DayTableSection
            key={`${p.id}-${p.totals.net}-${p.dayRows.filter((r) => r.edited).length}`}
            run={run}
            p={p}
            canEdit={canEdit}
          />
          <OvertimePanel
            key={`${p.id}-${p.totals.net}-${p.overtime?.carry?.minutes ?? 0}-${p.overtime?.duePaid?.minutes ?? 0}`}
            run={run}
            p={p}
            canEdit={canEdit}
          />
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
          {p.adjustments.length > 0 && (
            <section className="space-y-1 text-sm">
              <h3 className="font-semibold">One-time amounts</h3>
              {p.adjustments.map((a) => (
                <div key={a.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    {a.label}{' '}
                    <span className="text-muted-foreground text-xs">
                      {a.auto ? '· from the records' : a.byName ? `· by ${a.byName}` : ''}
                      {a.note ? ` · ${a.note}` : ''}
                    </span>
                  </span>
                  <span className="tabular">
                    {a.kind === 'DEDUCTION' ? '− ' : '+ '}
                    {rupeesOf(a.amount)}
                  </span>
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

function ReopenDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const reopen = useReopenRun(id);
  const [reason, setReason] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && !reopen.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reopen this payroll?</DialogTitle>
          <DialogDescription>
            It goes back to draft and its days unlock. Staff stop seeing this month&apos;s payslip
            until it is finalized again. The reason is kept in the history.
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

function PaidDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const paid = useMarkPaid(id);
  const [paidOn, setPaidOn] = useState(businessDate());
  const [reference, setReference] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && !paid.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark salaries paid</DialogTitle>
          <DialogDescription>
            After this the month cannot be reopened; later corrections go in as one-time amounts in
            a coming month.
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
                { paidOn, reference: reference.trim() || null },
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
