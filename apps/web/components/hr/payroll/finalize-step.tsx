'use client';

import { CheckCircle2, Lock, RotateCcw, Wallet } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { PayrollRunDetailDto } from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useFinalizeRun } from '@/lib/api/hr-payroll';
import { businessDate, formatDate, formatDay } from '@/lib/format';
import { rowOf } from '@/lib/hr-payroll-steps';
import { rupeesOf } from '@/lib/hr-salary';

const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');
const STATE = { DRAFT: 'Draft', FINALIZED: 'Finalized', PAID: 'Paid' } as const;

/**
 * Step 2: finalize some people or everyone ready, then mark them paid. A finalized person is
 * frozen and sees their payslip; the rest stay open in the table.
 */
export function FinalizeStep({
  run,
  canEdit,
  isAdmin,
  onOpen,
  onPaid,
  onReopen,
  onBack,
}: {
  run: PayrollRunDetailDto;
  canEdit: boolean;
  isAdmin: boolean;
  onOpen: (userId: string) => void;
  onPaid: (userIds: string[] | null) => void;
  onReopen: (userId: string | null) => void;
  onBack: () => void;
}) {
  const finalize = useFinalizeRun(run.id);
  const [zeroReason, setZeroReason] = useState('');
  const settlement = run.kind === 'SETTLEMENT';
  const zero = settlement && run.payslips[0]?.totals.net === 0;
  const problem = !settlement || run.status !== 'DRAFT' ? null
    : !run.lastWorkingDay ? 'Record the last working day first.'
    : businessDate() <= run.lastWorkingDay ? 'Finalize after the last working day (' + formatDay(run.lastWorkingDay) + ', IST).'
    : run.payslips.length !== 1 || run.skipped.length ? 'A valid payslip is required. Resolve any skipped items and recalculate.'
    : null;
  const blocked = !!problem || (zero && !zeroReason.trim());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const rows = run.payslips.map((p) => ({ p, r: rowOf(p), why: p.totals.net < 0 ? 'Net pay is below zero: reduce a deduction in Review' : null }));
  const drafts = rows.filter((x) => x.p.status === 'DRAFT');
  const ready = drafts.filter((x) => !x.why);
  const waiting = rows.filter((x) => x.p.status === 'FINALIZED');
  const pickedDrafts = ready.filter((x) => picked.has(x.p.userId));
  const pickedWaiting = waiting.filter((x) => picked.has(x.p.userId));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const run1 = (ids: string[] | undefined, text: string) =>
    finalize.mutate({ userIds: ids, zeroReason: zero ? zeroReason.trim() : undefined }, {
      onSuccess: () => {
        toast.success(text);
        setPicked(new Set());
      },
      onError: (e) => toast.error(message(e)),
    });

  return (
    <section className="space-y-3">
      {problem && <p role="status" className="text-warning text-sm">{problem}</p>}
      {canEdit && zero && run.status === 'DRAFT' && (
        <label className="block text-sm">
          Reason for zero net settlement (required)
          <textarea className="mt-1 block w-full rounded-md border p-2" required maxLength={300}
            value={zeroReason} onChange={(e) => setZeroReason(e.target.value)} />
        </label>
      )}
      <div className="bg-card shadow-card flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <p className="mr-auto text-sm">
          <strong>{rows.filter((x) => x.p.status !== 'DRAFT').length}</strong> of {rows.length} finalized
          {rows.some((x) => x.p.status === 'PAID') && ` · ${rows.filter((x) => x.p.status === 'PAID').length} paid`}
          <span className="text-muted-foreground block text-xs">
            {settlement ? 'Finalizing the settlement leaves employment status and login access unchanged.'
              : <>A finalized person sees their payslip, and their own days, leave and overtime for {run.month} stop changing.</>}
          </span>
        </p>
        {canEdit && settlement && drafts.length > 0 && (
          <ConfirmButton
            title="Finalize settlement?"
            description="Review the net amount and deductions. Only an admin can reopen an unpaid settlement."
            confirmLabel="Finalize"
            onConfirm={() => run1(undefined, 'Settlement finalized')}
          >
            <Button disabled={blocked || ready.length !== 1 || finalize.isPending}>
              <Lock /> Finalize settlement
            </Button>
          </ConfirmButton>
        )}
        {canEdit && !settlement && drafts.length > 0 && (
          <>
            <Button
              variant="outline"
              disabled={blocked || pickedDrafts.length === 0 || finalize.isPending}
              onClick={() => run1(pickedDrafts.map((x) => x.p.userId), `Finalized ${pickedDrafts.length}`)}
            >
              <Lock /> {finalize.isPending ? 'Finalizing…' : `Finalize selected (${pickedDrafts.length})`}
            </Button>
            <ConfirmButton
              title={`Finalize ${ready.length} ready ${ready.length === 1 ? 'person' : 'people'}?`}
              description={
                ready.length < drafts.length
                  ? `${drafts.length - ready.length} with problems stay as drafts. Their payslips become visible to them and their month locks.`
                  : 'Their payslips become visible to them and their month locks. Only an Admin can reopen one.'
              }
              confirmLabel="Finalize"
              onConfirm={() => run1(undefined, `Finalized ${ready.length}`)}
            >
              <Button disabled={blocked || ready.length === 0 || finalize.isPending}>
                <Lock /> Finalize all ready ({ready.length})
              </Button>
            </ConfirmButton>
          </>
        )}
        {canEdit && waiting.length > 0 && (
          <>
            <Button variant="outline" disabled={pickedWaiting.length === 0} onClick={() => onPaid(pickedWaiting.map((x) => x.p.userId))}>
              <Wallet /> Mark selected paid ({pickedWaiting.length})
            </Button>
            <Button onClick={() => onPaid(null)}>
              <Wallet /> Mark all finalized paid ({waiting.length})
            </Button>
          </>
        )}
      </div>

      <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Person</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Net pay</TableHead>
              <TableHead>To fix</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ p, why }) => {
              const selectable = canEdit && (!settlement || p.status === 'FINALIZED') && (p.status === 'FINALIZED' || (p.status === 'DRAFT' && !why));
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${p.name}`}
                      disabled={!selectable}
                      checked={picked.has(p.userId)}
                      onCheckedChange={() => toggle(p.userId)}
                    />
                  </TableCell>
                  <TableCell>
                    <button type="button" className="font-medium hover:underline" onClick={() => onOpen(p.userId)}>
                      {p.name}
                    </button>
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.status === 'DRAFT' ? 'secondary' : p.status === 'PAID' ? 'outline' : 'default'}>
                      {STATE[p.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold">{rupeesOf(p.totals.net)}</TableCell>
                  <TableCell className="text-warning text-xs">
                    {why ?? (p.status === 'DRAFT' && p.warnings.length > 0 ? p.warnings.map((w) => w.message).join(' · ') : '')}
                  </TableCell>
                  <TableCell>
                    {isAdmin && p.status === 'FINALIZED' && run.kind === 'REGULAR' && (
                      <Button variant="ghost" size="sm" onClick={() => onReopen(p.userId)}>
                        <RotateCcw /> Reopen
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack}>
          ← Back to the table
        </Button>
        {isAdmin && run.status === 'FINALIZED' && (
          <Button variant="ghost" onClick={() => onReopen(null)}>
            <RotateCcw /> {settlement ? 'Reopen settlement' : 'Reopen the whole month'}
          </Button>
        )}
      </div>

      <details className="text-sm">
        <summary className="text-muted-foreground cursor-pointer">
          <CheckCircle2 className="mr-1 inline size-3.5" aria-hidden />
          History{run.paidOn ? ` · paid ${formatDay(run.paidOn)}` : ''}
        </summary>
        <ul className="mt-2 space-y-1">
          {run.history.map((h, i) => (
            <li key={i}>
              {formatDate(h.at)} · {h.action}
              {h.byName && ` by ${h.byName}`}
              {h.note && ` — ${h.note}`}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
