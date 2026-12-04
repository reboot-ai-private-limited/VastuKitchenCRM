'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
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
        <div className="bg-card overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground bg-muted/50 text-left text-xs">
              <tr>
                <th className="px-4 py-2 font-medium">Person</th>
                <th className="px-4 py-2 text-right font-medium">Working days</th>
                <th className="px-4 py-2 text-right font-medium">Weekly off</th>
                <th className="px-4 py-2 text-right font-medium">Holidays</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 font-medium">Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td className="px-4 py-2.5">
                    <p className="font-medium">{r.name}</p>
                    {r.designation && <p className="text-muted-foreground text-xs">{r.designation}</p>}
                  </td>
                  <td className="tabular px-4 py-2.5 text-right">{hm(r.byKind.WORKING_DAY)}</td>
                  <td className="tabular px-4 py-2.5 text-right">{hm(r.byKind.WEEKLY_OFF)}</td>
                  <td className="tabular px-4 py-2.5 text-right">{hm(r.byKind.HOLIDAY)}</td>
                  <td className="tabular px-4 py-2.5 text-right font-semibold">{hm(r.totalMinutes)}</td>
                  <td className="px-4 py-2.5">{r.allowed ? <Badge>Paid</Badge> : <Badge variant="outline">Not paid</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageBody>
  );
}
