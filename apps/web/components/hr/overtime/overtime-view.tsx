'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { useOvertimeSheet } from '@/lib/api/hr-attendance';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { currentMonth, monthLabel } from '@/lib/hr';
import type { Column, Row } from '@/lib/hr-report-grid';
import { hm } from '@/lib/hr-salary';
import { MonthStepper } from '../month-stepper';
import { ReportGrid } from '../reports/report-grid';
import { ListRow, Panel } from '../ui/primitives';

/**
 * Overtime for the month: who worked extra, from the punches. When the company pays overtime the
 * hours reach the payslip by themselves; HR changes them day by day in the payroll draft.
 */
export function OvertimeView() {
  const [month, setMonth] = useState(currentMonth());
  const q = useOvertimeSheet(month);
  const reg = useEmployeeRegister();
  const code = new Map((reg.data?.rows ?? []).map((r) => [r.userId, r.employeeCode]));
  const rows = q.data?.rows ?? [];
  const total = rows.reduce((n, r) => n + r.totalMinutes, 0);

  const grid: Row[] = rows.map((r) => ({
        employee: code.get(r.userId) ? `${code.get(r.userId)} · ${r.name}` : r.name,
        working: hm(r.byKind.WORKING_DAY),
        off: hm(r.byKind.WEEKLY_OFF),
        holiday: hm(r.byKind.HOLIDAY),
        extra: hm(r.totalMinutes),
      }));
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'working', label: 'Working days', align: 'right' },
    { key: 'off', label: 'Weekly off', align: 'right' },
    { key: 'holiday', label: 'Holidays', align: 'right' },
    { key: 'extra', label: 'Overtime hours', align: 'right' },
  ];

  return (
    <PageBody>
      <PageHeader title="Overtime" description="Review extra hours detected from attendance." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Overtime hours" value={hm(total)} loading={q.isPending} />
        <StatCard label="People" value={rows.length} loading={q.isPending} />
        <StatCard label="Payroll month" value={monthLabel(month)} href="/hr/payroll" />
      </div>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ReportGrid
          rows={grid}
          columns={columns}
          loading={q.isPending}
          file={`overtime-${month}.csv`}
          toolbar={<MonthStepper month={month} onChange={setMonth} />}
          empty="No overtime this month."
        />
      )}
      <p className="text-muted-foreground text-xs">
        Overtime reaches the payroll draft by itself. To change one person&apos;s days or hours, open
        the month in <Link className="text-primary underline" href="/hr/payroll">Payroll</Link>.
      </p>
      <Panel>
        <ListRow title="Overtime policies" sub="Turn overtime on, set the standard day and the rate." href="/hr/masters?section=overtime" />
      </Panel>
    </PageBody>
  );
}
