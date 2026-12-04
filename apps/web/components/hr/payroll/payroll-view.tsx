'use client';

import {
  ArrowLeft,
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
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
import { OvertimeSection } from './overtime-section';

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
  const q = usePayrollRun(id);
  const recalc = useRecalculateRun(id);
  const finalize = useFinalizeRun(id);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'reopen' | 'paid' | null>(null);
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  const draft = r.status === 'DRAFT';
  const slip = r.payslips.find((p) => p.userId === open) ?? null;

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
              ? 'Draft: check the payslips, add one-time amounts, then finalize. Staff see nothing until then.'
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
              {canEdit && draft && (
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
              )}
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
            </>
          }
        />
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="People" value={String(r.totals.people)} />
        <Stat label="Gross" value={rupeesOf(r.totals.gross)} />
        <Stat label="Net pay" value={rupeesOf(r.totals.net)} strong />
        <Stat label="Employer contributions" value={rupeesOf(r.totals.employer)} />
      </section>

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
                <TableCell className="tabular text-right">
                  {rupeesOf(p.totals.deductions)}
                </TableCell>
                <TableCell className="tabular text-right font-semibold">
                  {rupeesOf(p.totals.net)}
                </TableCell>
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

      {slip && (
        <PayslipSheet run={r} p={slip} canEdit={canEdit && draft} onClose={() => setOpen(null)} />
      )}
      {dialog === 'reopen' && <ReopenDialog id={r.id} onClose={() => setDialog(null)} />}
      {dialog === 'paid' && <PaidDialog id={r.id} onClose={() => setDialog(null)} />}
    </PageBody>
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
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>{p.name}</SheetTitle>
          <SheetDescription>
            {monthLabel(p.month)} · {p.factorExplain}
            {p.ctcAnnual ? ` · CTC ₹${p.ctcAnnual.toLocaleString('en-IN')} a year` : ''}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {p.warnings.length > 0 && (
            <ul className="bg-warning-soft text-warning space-y-1 rounded-md p-3 text-xs">
              {p.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          )}
          <PayslipDocument p={p} className="border-0 p-0 sm:p-0" />
          <OvertimeSection
            key={`${p.id}-${p.overtime?.hr?.at ?? 'none'}`}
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
          <Button variant="outline" asChild>
            <Link href={`/hr/payslips/${p.id}`} target="_blank">
              <Printer /> Printable payslip
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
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
