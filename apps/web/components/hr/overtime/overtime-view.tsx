'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useOvertimeSheet } from '@/lib/api/hr-attendance';
import { currentMonth, monthLabel } from '@/lib/hr';
import { hm, rupeesOf } from '@/lib/hr-salary';
import { MonthStepper } from '../month-stepper';

const STATUS = { NOT_RUN: 'Not in payroll yet', DRAFT: 'In draft payroll', FINALIZED: 'Paid out' } as const;

const hours = (minutes: number) => (minutes > 0 ? hm(minutes) : '—');
const money = (paise: number) => (paise > 0 ? rupeesOf(paise) : '—');

/**
 * Overtime for the month: what each person earned, what payroll paid, what was held back (due)
 * and what earlier months still owe. A row opens the person's days.
 */
export function OvertimeView() {
  const [month, setMonth] = useState(currentMonth());
  const q = useOvertimeSheet(month);
  const rows = q.data?.rows ?? [];
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const earned = sum((r) => r.totalMinutes);
  const paid = sum((r) => r.payout?.paidMinutes ?? 0);
  const paidAmount = sum((r) => r.payout?.paidAmount ?? 0);
  const due = sum((r) => (r.payout?.dueMinutes ?? 0) + (r.payout?.previousDueMinutes ?? 0) - (r.payout?.duePaidMinutes ?? 0));
  const dueAmount = sum((r) => (r.payout?.dueAmount ?? 0) + (r.payout?.previousDueAmount ?? 0) - (r.payout?.duePaidAmount ?? 0));

  return (
    <PageBody>
      <PageHeader title="Overtime" description="Extra hours from attendance, what payroll paid and what is still due." />
      <div className="flex flex-wrap items-center gap-2">
        <MonthStepper month={month} onChange={setMonth} />
        <Link className="text-primary ml-auto text-sm underline" href="/hr/masters?section=overtime">
          Overtime policy
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Overtime hours" value={hm(earned)} loading={q.isPending} />
        <StatCard label="Paid" value={`${hm(paid)} · ${rupeesOf(paidAmount)}`} loading={q.isPending} />
        <StatCard label="Due (not paid yet)" value={`${hm(Math.max(0, due))} · ${rupeesOf(Math.max(0, dueAmount))}`} loading={q.isPending} />
        <StatCard label="People" value={rows.length} loading={q.isPending} />
      </div>
      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={Clock} title="No overtime" description={`Nobody worked extra in ${monthLabel(month)}, and nothing is due from before.`} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Overtime</TableHead>
                <TableHead className="text-right">Paid hrs</TableHead>
                <TableHead className="text-right">Paid ₹</TableHead>
                <TableHead className="text-right">Due hrs</TableHead>
                <TableHead className="text-right">Due ₹</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Due from earlier</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const p = r.payout;
                const open = p?.status !== 'NOT_RUN';
                // Held back this month, plus what earlier months still owe, less what was paid from them now.
                const dueMin = (p?.dueMinutes ?? 0) + Math.max(0, (p?.previousDueMinutes ?? 0) - (p?.duePaidMinutes ?? 0));
                const dueAmt = (p?.dueAmount ?? 0) + Math.max(0, (p?.previousDueAmount ?? 0) - (p?.duePaidAmount ?? 0));
                return (
                  <TableRow key={r.userId}>
                    <TableCell>
                      <Link href={`/hr/overtime/${r.userId}?month=${month}`} className="font-semibold hover:underline">
                        {r.name}
                      </Link>
                      <span className="text-muted-foreground block text-xs">
                        {r.designation ?? '—'}
                        {!r.allowed && r.totalMinutes > 0 ? ' · not paid by their rule' : ''}
                      </span>
                    </TableCell>
                    <TableCell className="tabular text-right font-medium">{hours(r.totalMinutes)}</TableCell>
                    <TableCell className="tabular text-right">{open ? hours(p?.paidMinutes ?? 0) : '—'}</TableCell>
                    <TableCell className="tabular text-right">{open ? money(p?.paidAmount ?? 0) : '—'}</TableCell>
                    <TableCell className="tabular text-right">{hours(dueMin)}</TableCell>
                    <TableCell className="tabular text-right">{money(dueAmt)}</TableCell>
                    <TableCell className="tabular text-muted-foreground hidden text-right lg:table-cell">
                      {(p?.previousDueMinutes ?? 0) > 0 ? `${hm(p!.previousDueMinutes)} · ${rupeesOf(p!.previousDueAmount)}` : '—'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={p?.status === 'FINALIZED' ? 'default' : 'outline'}>{STATUS[p?.status ?? 'NOT_RUN']}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Paid and due come from the month&apos;s payroll. In Payroll, HR can hold some overtime back (it
        becomes due) and pay earlier dues. Open a person to see the days and edit them.
      </p>
    </PageBody>
  );
}
