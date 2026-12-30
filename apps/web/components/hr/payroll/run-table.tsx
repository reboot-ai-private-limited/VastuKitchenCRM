'use client';

import { ArrowRight, Pencil, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { PayrollRunDetailDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { rowOf, isFinal, type PayrollRow } from '@/lib/hr-payroll-steps';
import { rupeesOf } from '@/lib/hr-salary';

type Filter = 'WORKERS' | 'ALL' | 'ATTENTION' | 'CHANGED';

const hours = (m: number) => (m <= 0 ? '' : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);
const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Step 1: everyone's month in one table. Review opens the person's days, overtime and extras. */
export function RunTable({
  run,
  attention,
  recalc,
  canEdit,
  onOpen,
  onNext,
}: {
  run: PayrollRunDetailDto;
  attention: { corrections: number; leave: number };
  recalc: React.ReactNode;
  canEdit: boolean;
  onOpen: (userId: string) => void;
  onNext: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const rows = run.payslips.map((p) => ({ p, r: rowOf(p) }));
  const flagged = (x: { p: (typeof rows)[number]['p']; r: PayrollRow }) => x.p.warnings.length > 0 || x.r.blocked;
  const shown = rows.filter((x) => (filter === 'WORKERS' ? x.p.isWorker : filter === 'ATTENTION' ? flagged(x) : filter === 'CHANGED' ? x.r.changed : true));
  const total = (f: (r: PayrollRow) => number) => rows.reduce((n, x) => n + f(x.r), 0);
  const counts = { WORKERS: rows.filter((x) => x.p.isWorker).length, ALL: rows.length, ATTENTION: rows.filter(flagged).length, CHANGED: rows.filter((x) => x.r.changed).length };

  return (
    <section className="space-y-3">
      {(run.notes.length > 0 || run.skipped.length > 0 || attention.corrections > 0 || attention.leave > 0) && (
        <div className="bg-warning-soft text-warning space-y-1 rounded-xl p-4 text-sm">
          {attention.corrections > 0 && (
            <p>
              {attention.corrections} attendance corrections waiting.{' '}
              <Link className="underline" href="/hr/attendance?tab=corrections">
                Open
              </Link>
            </p>
          )}
          {attention.leave > 0 && (
            <p>
              {attention.leave} leave requests waiting.{' '}
              <Link className="underline" href="/hr/leave">
                Open
              </Link>
            </p>
          )}
          {run.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          {run.skipped.length > 0 && <SkippedNote skipped={run.skipped} />}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', 'WORKERS', 'ATTENTION', 'CHANGED'] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => setFilter(f)}>
            {f === 'ALL' ? 'Everyone' : f === 'WORKERS' ? 'Workers' : f === 'ATTENTION' ? 'Needs attention' : 'Changed by HR'} · {counts[f]}
          </Button>
        ))}
        <span className="flex-1" />
        {recalc}
        <Button onClick={onNext}>
          Finalize &amp; pay <ArrowRight />
        </Button>
      </div>

      <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Working days</TableHead>
              <TableHead className="text-right">Worked</TableHead>
              <TableHead className="text-right">Basic</TableHead>
              <TableHead className="text-right">Allowances</TableHead>
              <TableHead className="text-right">Overtime paid</TableHead>
              <TableHead className="text-right">Overtime due</TableHead>
              <TableHead className="text-right">Loan / advance</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-muted-foreground py-8 text-center text-sm">
                  Nobody here.
                </TableCell>
              </TableRow>
            )}
            {shown.map(({ p, r }) => (
              <TableRow key={p.id} className="cursor-pointer" onClick={() => onOpen(p.userId)}>
                <TableCell>
                  <span className="font-medium">{p.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    {p.isWorker && <Badge variant="outline">Worker</Badge>}
                    {isFinal(p) && <Badge variant="secondary">{p.status === 'PAID' ? 'Paid' : 'Finalized'}</Badge>}
                    {r.changed && <Badge variant="outline">Changed</Badge>}
                    {r.blocked && <Badge variant="destructive">Net below zero</Badge>}
                    {p.warnings.length > 0 && (
                      <span className="text-warning inline-flex items-center gap-1 text-xs" title={p.warnings.map((w) => w.message).join('\n')}>
                        <TriangleAlert className="size-3.5" /> {p.warnings.length}
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="tabular text-right">{r.workingDays}</TableCell>
                <TableCell className="tabular text-right">
                  {days(r.worked)}
                  {(r.leave > 0 || r.lopDays > 0) && (
                    <span className="text-muted-foreground block text-xs">
                      {[r.leave > 0 && `${days(r.leave)} leave`, r.lopDays > 0 && `${days(r.lopDays)} loss of pay`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="tabular text-right">{rupeesOf(r.basic)}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(r.allowances)}</TableCell>
                <TableCell className="tabular text-right">
                  {r.overtimePaid > 0 ? rupeesOf(r.overtimePaid) : '—'}
                  {r.overtimeMinutes > 0 && (
                    <span className="text-muted-foreground block text-xs">
                      {r.overtimeOff && r.overtimePaid === 0 ? `Not paid · ${hours(r.overtimeMinutes)}` : `${hours(r.overtimeMinutes)} total`}
                    </span>
                  )}
                </TableCell>
                <TableCell className="tabular text-right">
                  {r.overtimeDue > 0 ? rupeesOf(r.overtimeDue) : '—'}
                  <span className="text-muted-foreground block text-xs">{hours(r.overtimeDueMinutes)}</span>
                </TableCell>
                <TableCell className="tabular text-right">
                  {r.loan > 0 ? rupeesOf(r.loan) : r.loanBalance > 0 ? '₹0' : '—'}
                  {r.loanBalance > 0 && (
                    <span className="text-muted-foreground block text-xs">
                      Owes {rupeesOf(r.loanBalance)} · left {rupeesOf(r.loanBalance - r.loan)}
                    </span>
                  )}
                </TableCell>
                <TableCell className={`tabular text-right font-semibold ${r.blocked ? 'text-destructive' : ''}`}>
                  {rupeesOf(r.net)}
                </TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" onClick={(e) => (e.stopPropagation(), onOpen(p.userId))}>
                    {canEdit && !isFinal(p) ? (
                      <>
                        <Pencil /> Review
                      </>
                    ) : (
                      'View'
                    )}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {filter === 'ALL' && (
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Total · {rows.length} people</TableCell>
                <TableCell />
                <TableCell />
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.basic))}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.allowances))}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.overtimePaid))}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.overtimeDue))}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.loan))}</TableCell>
                <TableCell className="tabular text-right">{rupeesOf(total((r) => r.net))}</TableCell>
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        Net is after PF, ESI, tax and other deductions. Loan recovery is cut if it would take pay below zero; the rest is
        asked for next month.
      </p>
    </section>
  );
}

/** People left out, grouped by reason so a long list reads as one line. */
function SkippedNote({ skipped }: { skipped: PayrollRunDetailDto['skipped'] }) {
  const [open, setOpen] = useState(false);
  const clean = (r: string) => r.replace(/\s*\(.*\)\s*$/, '').trim();
  const reasons = [...new Set(skipped.map((s) => clean(s.reason)))];
  return (
    <div>
      <p>
        {skipped.length} {skipped.length === 1 ? 'person' : 'people'} not paid: {reasons.map((r) => r.toLowerCase()).join(', ')}.{' '}
        <button type="button" className="underline" onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide' : 'See who'}
        </button>{' '}
        ·{' '}
        <Link className="underline" href="/hr/employees">
          Set their pay
        </Link>
      </p>
      {open && <p className="mt-1 text-xs">{skipped.map((s) => s.name).join(', ')}</p>}
    </div>
  );
}
