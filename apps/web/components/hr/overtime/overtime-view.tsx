'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel, Pill } from '../ui/primitives';
import { useOvertimeSheet } from '@/lib/api/hr-attendance';
import { currentMonth } from '@/lib/hr';
import { hm } from '@/lib/hr-salary';
import { MonthStepper } from '../month-stepper';

/**
 * Overtime for the month: who worked extra (from the punches) and whether their rule pays it.
 * Paid hours go onto the payslip by themselves; HR sets or changes them in the payroll draft.
 */
export function OvertimeView() {
  const [month, setMonth] = useState(currentMonth());
  const q = useOvertimeSheet(month);
  const rows = q.data?.rows ?? [];
  const paid = rows.filter((r) => r.allowed);
  const unpaid = rows.filter((r) => !r.allowed);
  const sum = (rs: typeof rows) => rs.reduce((n, r) => n + r.totalMinutes, 0);

  return (
    <PageBody>
      <PageHeader
        title="Overtime"
        description="Extra hours from the punches, and whether each person's rule pays them."
        actions={
          <>
            <MonthStepper month={month} onChange={setMonth} />
            <Button variant="outline" asChild>
              <Link href="/hr/masters?section=overtime">Overtime rules</Link>
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="People with overtime" value={rows.length} loading={q.isPending} />
        <StatCard label="Paid hours" value={hm(sum(paid))} sub={`${paid.length} people`} loading={q.isPending} />
        <StatCard label="Not paid by their rule" value={hm(sum(unpaid))} sub={`${unpaid.length} people`} loading={q.isPending} />
        <StatCard label="Payroll" value="Adjust there" href="/hr/payroll" />
      </div>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isPending ? (
        <Skeleton className="h-48 w-full rounded-xl" aria-hidden />
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">
          No overtime this month.
        </p>
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Working days</TableHead>
                <TableHead className="text-right">Weekly off</TableHead>
                <TableHead className="text-right">Holidays</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Rule</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.userId}>
                  <TableCell>
                    <span className="font-medium">{r.name}</span>
                    {r.designation && <span className="text-muted-foreground block text-xs">{r.designation}</span>}
                  </TableCell>
                  <TableCell className="tabular text-right">{hm(r.byKind.WORKING_DAY)}</TableCell>
                  <TableCell className="tabular text-right">{hm(r.byKind.WEEKLY_OFF)}</TableCell>
                  <TableCell className="tabular text-right">{hm(r.byKind.HOLIDAY)}</TableCell>
                  <TableCell className="tabular text-right font-semibold">{hm(r.totalMinutes)}</TableCell>
                  <TableCell>{r.allowed ? <Pill>Paid</Pill> : <Badge variant="outline">Not paid</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </PageBody>
  );
}
