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
 * Overtime for the month (prototype screen 7): who worked extra, from the punches, and whether
 * their rule pays it. Paid hours reach the payslip by themselves; HR changes them in the payroll draft.
 */
export function OvertimeView() {
  const [month, setMonth] = useState(currentMonth());
  const q = useOvertimeSheet(month);
  const reg = useEmployeeRegister();
  const code = new Map((reg.data?.rows ?? []).map((r) => [r.userId, r.employeeCode]));
  const rows = q.data?.rows ?? [];
  const paid = rows.filter((r) => r.allowed);
  const unpaid = rows.filter((r) => !r.allowed);
  const sum = (rs: typeof rows) => rs.reduce((n, r) => n + r.totalMinutes, 0);

  const grid: Row[] = rows.map((r) => ({
        employee: code.get(r.userId) ? `${code.get(r.userId)} · ${r.name}` : r.name,
        working: hm(r.byKind.WORKING_DAY),
        off: hm(r.byKind.WEEKLY_OFF),
        holiday: hm(r.byKind.HOLIDAY),
        extra: hm(r.totalMinutes),
        approved: r.allowed ? hm(r.totalMinutes) : '—',
        status: r.allowed ? 'Paid by rule' : 'Not paid by rule',
      }));
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'working', label: 'Working days', align: 'right' },
    { key: 'off', label: 'Weekly off', align: 'right' },
    { key: 'holiday', label: 'Holidays', align: 'right' },
    { key: 'extra', label: 'Extra hours', align: 'right' },
    { key: 'approved', label: 'Paid hours', align: 'right' },
    { key: 'status', label: 'Status' },
  ];

  return (
    <PageBody>
      <PageHeader title="Overtime" description="Review extra hours detected from attendance." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Not paid by their rule" value={unpaid.length} sub={hm(sum(unpaid))} loading={q.isPending} />
        <StatCard label="Paid hours" value={hm(sum(paid))} sub={`${paid.length} people`} loading={q.isPending} />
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
          filterBy={[{ key: 'status', label: 'Status' }]}
          empty="No overtime this month."
        />
      )}
      <p className="text-muted-foreground text-xs">
        Paid hours reach the payroll draft by themselves. To change one person&apos;s hours, open the
        month in <Link className="text-primary underline" href="/hr/payroll">Payroll</Link>.
      </p>
      <Panel>
        <ListRow title="Overtime policies" sub="Define eligibility and approval rules." href="/hr/masters?section=overtime" />
      </Panel>
    </PageBody>
  );
}
