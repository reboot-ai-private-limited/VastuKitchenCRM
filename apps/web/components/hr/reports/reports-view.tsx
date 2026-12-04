'use client';

import { Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import { useLeaveSheet } from '@/lib/api/hr-leave';
import { useLedgerMonth, useOvertimeSheet } from '@/lib/api/hr-attendance';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { toCsv } from '@/lib/csv';
import { downloadText } from '@/lib/download';
import { currentMonth } from '@/lib/hr';
import { hm } from '@/lib/hr-salary';
import { MonthStepper } from '../month-stepper';

/** Reports hub: each card downloads a CSV for the chosen month (where a month applies). */
export function ReportsView() {
  const [month, setMonth] = useState(currentMonth());
  const register = useEmployeeRegister();
  const ledger = useLedgerMonth(month);
  const overtime = useOvertimeSheet(month);
  const leave = useLeaveSheet(true);
  const [busy, setBusy] = useState<string | null>(null);

  const reports = [
    {
      id: 'register',
      title: 'Employee register',
      text: 'Everyone with code, designation, joining, confirmation, manager and exit status.',
      ready: !!register.data,
      build: () => {
        const rows = register.data!.rows;
        return toCsv([
          ['Code', 'Name', 'Phone', 'Department', 'Designation', 'Role', 'Type', 'Joined', 'Confirmed', 'State', 'Reports to', 'Status', 'Last working day'],
          ...rows.map((r) => [r.employeeCode ?? '', r.name, r.phone ?? '', r.department ?? '', r.designation ?? '', r.role, r.employmentType, r.joiningDate ?? '', r.confirmedOn ?? '', r.workState ?? '', r.reportingManager ?? '', r.active ? r.status : 'INACTIVE', r.lastWorkingDay ?? '']),
        ]);
      },
      file: 'employee-register.csv',
    },
    {
      id: 'attendance',
      title: 'Attendance summary',
      text: 'Present, half days, absent, leave, late, loss of pay and paid days for the month.',
      ready: !!ledger.data,
      monthly: true,
      build: () =>
        toCsv([
          ['Name', 'Working days', 'Present', 'Half days', 'Absent', 'Leave', 'Late', 'Weekly offs', 'Holidays', 'Loss of pay', 'Paid days'],
          ...ledger.data!.rows.map(({ name, summary: s }) => [name, s.workingDays, s.present, s.halfDays, s.absent, s.leave, s.late, s.weeklyOffs, s.holidays, s.lopDays, s.paidDays].map(String)),
        ]),
      file: `attendance-${month}.csv`,
    },
    {
      id: 'overtime',
      title: 'Overtime',
      text: 'Extra hours by working day, weekly off and holiday, and whether the rule pays them.',
      ready: !!overtime.data,
      monthly: true,
      build: () =>
        toCsv([
          ['Name', 'Working days', 'Weekly off', 'Holidays', 'Total', 'Paid'],
          ...overtime.data!.rows.map((r) => [r.name, hm(r.byKind.WORKING_DAY), hm(r.byKind.WEEKLY_OFF), hm(r.byKind.HOLIDAY), hm(r.totalMinutes), r.allowed ? 'Yes' : 'No']),
        ]),
      file: `overtime-${month}.csv`,
    },
    {
      id: 'leave',
      title: 'Leave balances',
      text: 'Current balance of every leave type for everyone.',
      ready: !!leave.data,
      build: () =>
        toCsv([
          ['Name', 'Joined', ...leave.data!.types.map((t) => t.name)],
          ...leave.data!.rows.map((r) => [r.name, r.joiningDate ?? '', ...leave.data!.types.map((t) => String(r.balances[t.code] ?? 0))]),
        ]),
      file: 'leave-balances.csv',
    },
  ];

  async function run(r: (typeof reports)[number]) {
    setBusy(r.id);
    try {
      downloadText(r.file, r.build());
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not build the file.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <PageBody>
      <PageHeader
        title="Reports"
        description="Download HR figures as CSV. Salary, bank, PF, ESI, professional tax and income tax files are on each payroll run."
        actions={<MonthStepper month={month} onChange={setMonth} />}
      />
      <div className="grid gap-3 md:grid-cols-2">
        {reports.map((r) => (
          <section key={r.id} className="bg-card shadow-card flex flex-col gap-2 rounded-xl border p-4">
            <h2 className="text-sm font-semibold">
              {r.title}
              {r.monthly && <span className="text-muted-foreground font-normal"> · for the month above</span>}
            </h2>
            <p className="text-muted-foreground flex-1 text-sm">{r.text}</p>
            <div>
              <Button variant="outline" size="sm" disabled={!r.ready || busy === r.id} onClick={() => run(r)}>
                <Download /> Download CSV
              </Button>
            </div>
          </section>
        ))}
        <section className="bg-card shadow-card flex flex-col gap-2 rounded-xl border p-4">
          <h2 className="text-sm font-semibold">Salary &amp; statutory files</h2>
          <p className="text-muted-foreground flex-1 text-sm">Salary register, bank transfer, EPF ECR, ESI, professional tax and income tax deducted.</p>
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/hr/payroll">Open payroll runs</Link>
            </Button>
          </div>
        </section>
      </div>
    </PageBody>
  );
}
