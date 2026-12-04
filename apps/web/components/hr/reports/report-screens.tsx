'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useLedgerMonth, useOvertimeSheet } from '@/lib/api/hr-attendance';
import { useLeaveSheet } from '@/lib/api/hr-leave';
import { downloadPayrollExport, EXPORTS, usePayrollRun, usePayrollRuns } from '@/lib/api/hr-payroll';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { formatDate, formatINR } from '@/lib/format';
import { currentMonth, monthLabel } from '@/lib/hr';
import type { Column, Row } from '@/lib/hr-report-grid';
import { MonthStepper } from '../month-stepper';
import { NoteBox, Panel } from '../ui/primitives';
import { ReportGrid } from './report-grid';

export const REPORTS = [
  { slug: 'employee-register', id: '2.1', title: 'Employee register', text: 'Employee master, joining and exit details.' },
  { slug: 'attendance-overtime', id: '2.2', title: 'Attendance & overtime report', text: 'Monthly attendance and approved overtime.' },
  { slug: 'salary-register', id: '2.3', title: 'Salary register & bank sheet', text: 'Review employee-wise payments and department cost.' },
  { slug: 'statutory', id: '2.4', title: 'Statutory reports', text: 'PF / ECR, ESIC, PT, LWF and TDS summaries.' },
  { slug: 'leave-history', id: '2.5', title: 'Leave & HR history', text: 'Leave balances, joining, confirmation and exit dates.' },
] as const;

const rupees = (v: unknown) => (typeof v === 'number' ? formatINR(v) : '');
const days = (v: unknown) => (typeof v === 'number' ? String(v) : '');
const STATUS = { ACTIVE: 'Active', NOTICE: 'On notice', EXITED: 'Exited' } as const;
const TYPE = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();
const who = (code: string | null, name: string) => (code ? `${code} · ${name}` : name);

/** One report screen: crumb, title, then the grid. */
export function ReportScreen({ slug }: { slug: string }) {
  const meta = REPORTS.find((r) => r.slug === slug);
  return (
    <PageBody>
      <div>
        <p className="text-muted-foreground mb-3 text-xs">
          <Link href="/hr/reports" className="text-primary">
            Reports
          </Link>{' '}
          › {meta?.title ?? 'Report'}
        </p>
        <PageHeader title={meta?.title ?? 'Report'} description={meta?.text ?? 'No such report.'} />
      </div>
      {slug === 'employee-register' && <EmployeeRegister />}
      {slug === 'attendance-overtime' && <AttendanceOvertime />}
      {slug === 'salary-register' && <SalaryRegister />}
      {slug === 'statutory' && <Statutory />}
      {slug === 'leave-history' && <LeaveHistory />}
      {!meta && <p className="text-muted-foreground text-sm">Pick a report from the Reports page.</p>}
    </PageBody>
  );
}

function EmployeeRegister() {
  const q = useEmployeeRegister();
  const rows = useMemo<Row[]>(
    () =>
      (q.data?.rows ?? []).map((r) => ({
        employee: who(r.employeeCode, r.name),
        department: r.department ?? '',
        designation: r.designation ?? '',
        type: TYPE(r.employmentType),
        joining: r.joiningDate ? formatDate(r.joiningDate) : '',
        status: r.active ? STATUS[r.status] : 'Inactive',
        manager: r.reportingManager ?? '',
        lastDay: r.lastWorkingDay ? formatDate(r.lastWorkingDay) : '',
      })),
    [q.data],
  );
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'type', label: 'Type' },
    { key: 'joining', label: 'Joining' },
    { key: 'status', label: 'Status' },
    { key: 'manager', label: 'Reports to' },
    { key: 'lastDay', label: 'Last working day' },
  ];
  return (
    <ReportGrid
      rows={rows}
      columns={columns}
      loading={q.isPending}
      file="employee-register.csv"
      filterBy={[
        { key: 'department', label: 'Department' },
        { key: 'type', label: 'Type' },
        { key: 'status', label: 'Status' },
      ]}
    />
  );
}

function AttendanceOvertime() {
  const [month, setMonth] = useState(currentMonth());
  const ledger = useLedgerMonth(month);
  const ot = useOvertimeSheet(month);
  const reg = useEmployeeRegister();
  const rows = useMemo<Row[]>(() => {
    const people = new Map((reg.data?.rows ?? []).map((r) => [r.userId, r]));
    const minutes = new Map((ot.data?.rows ?? []).map((r) => [r.userId, r.totalMinutes]));
    return (ledger.data?.rows ?? []).map(({ userId, name, summary: s }) => ({
      employee: who(people.get(userId)?.employeeCode ?? null, name),
      department: people.get(userId)?.department ?? '',
      working: s.workingDays,
      present: s.present,
      half: s.halfDays,
      absent: s.absent,
      leave: s.leave,
      late: s.late,
      lop: s.lopDays,
      paid: s.paidDays,
      ot: Math.round(((minutes.get(userId) ?? 0) / 60) * 100) / 100,
    }));
  }, [ledger.data, ot.data, reg.data]);
  const n = (key: string, label: string, sum = false): Column => ({ key, label, align: 'right', sum, format: days });
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'department', label: 'Department' },
    n('working', 'Working days'),
    n('present', 'Present', true),
    n('half', 'Half days', true),
    n('absent', 'Absent', true),
    n('leave', 'Leave', true),
    n('late', 'Late', true),
    n('lop', 'LOP', true),
    n('paid', 'Paid days', true),
    n('ot', 'OT hours', true),
  ];
  return (
    <ReportGrid
      rows={rows}
      columns={columns}
      loading={ledger.isPending}
      file={`attendance-overtime-${month}.csv`}
      toolbar={<MonthStepper month={month} onChange={setMonth} />}
      filterBy={[{ key: 'department', label: 'Department' }]}
    />
  );
}

/** The payroll run for a month (the latest regular one), with its payslips. */
function useMonthRun(month: string) {
  const runs = usePayrollRuns();
  const run = (runs.data ?? []).filter((r) => r.kind === 'REGULAR' && r.month === month).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const detail = usePayrollRun(run?.id ?? null);
  return { run, detail, loading: runs.isPending || (!!run && detail.isPending) };
}

const RUN_STATUS = { DRAFT: 'Draft', FINALIZED: 'Finalized', PAID: 'Paid' } as const;

function RunFiles({ runId, month, kinds }: { runId: string; month: string; kinds: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {EXPORTS.filter((e) => kinds.includes(e.kind)).map((e) => (
        <Button
          key={e.kind}
          variant="outline"
          size="sm"
          onClick={() => downloadPayrollExport(runId, month, e).catch((err) => toast.error(err instanceof ApiError ? err.message : 'Could not download.'))}
        >
          {e.label}
        </Button>
      ))}
    </div>
  );
}

function SalaryRegister() {
  const [month, setMonth] = useState(currentMonth());
  const { run, detail, loading } = useMonthRun(month);
  const reg = useEmployeeRegister();
  const dept = useMemo(() => new Map((reg.data?.rows ?? []).map((r) => [r.userId, r.department ?? ''])), [reg.data]);
  const slips = useMemo(() => detail.data?.payslips ?? [], [detail.data]);
  const rows = useMemo<Row[]>(
    () =>
      slips.map((p) => ({
        employee: who(p.employeeCode, p.name),
        department: dept.get(p.userId) ?? '',
        paid: p.days.paidDays,
        gross: p.totals.gross / 100,
        deductions: p.totals.deductions / 100,
        net: p.totals.net / 100,
        employer: p.totals.employer / 100,
        payment: run ? RUN_STATUS[run.status] : '',
        bank: p.bank.accountLast4 ? `XXXX${p.bank.accountLast4}` : '',
      })),
    [slips, dept, run],
  );
  const money = (key: string, label: string): Column => ({ key, label, align: 'right', sum: true, format: rupees });
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'paid', label: 'Paid days', align: 'right', format: days },
    money('gross', 'Gross'),
    money('deductions', 'Deductions'),
    money('net', 'Net'),
    money('employer', 'Employer cost'),
    { key: 'bank', label: 'Bank account' },
    { key: 'payment', label: 'Payment' },
  ];
  const byDept = useMemo(() => {
    const m = new Map<string, { people: number; gross: number; net: number; employer: number }>();
    for (const r of rows) {
      const k = String(r['department'] || 'No department');
      const x = m.get(k) ?? { people: 0, gross: 0, net: 0, employer: 0 };
      x.people += 1;
      x.gross += Number(r['gross']);
      x.net += Number(r['net']);
      x.employer += Number(r['employer']);
      m.set(k, x);
    }
    return [...m.entries()].sort((a, b) => b[1].gross - a[1].gross);
  }, [rows]);

  return (
    <div className="space-y-4">
      <ReportGrid
        rows={rows}
        columns={columns}
        loading={loading}
        file={`salary-register-${month}.csv`}
        empty={`No payroll run for ${monthLabel(month)} yet. Start one in Payroll.`}
        toolbar={<MonthStepper month={month} onChange={setMonth} />}
        filterBy={[{ key: 'department', label: 'Department' }]}
      />
      {run && <RunFiles runId={run.id} month={month} kinds={['register', 'bank']} />}
      {byDept.length > 0 && (
        <Panel>
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Department cost · {monthLabel(month)}</h2>
          <table className="w-full text-[13px]">
            <thead className="bg-[#f3f6f4] text-xs">
              <tr>
                <th className="text-muted-foreground px-4 py-2 text-left font-medium">Department</th>
                <th className="text-muted-foreground px-4 py-2 text-right font-medium">People</th>
                <th className="text-muted-foreground px-4 py-2 text-right font-medium">Gross</th>
                <th className="text-muted-foreground px-4 py-2 text-right font-medium">Net</th>
                <th className="text-muted-foreground px-4 py-2 text-right font-medium">Employer cost</th>
              </tr>
            </thead>
            <tbody>
              {byDept.map(([name, x]) => (
                <tr key={name} className="border-t">
                  <td className="px-4 py-2 font-medium">{name}</td>
                  <td className="tabular px-4 py-2 text-right">{x.people}</td>
                  <td className="tabular px-4 py-2 text-right">{formatINR(x.gross)}</td>
                  <td className="tabular px-4 py-2 text-right">{formatINR(x.net)}</td>
                  <td className="tabular px-4 py-2 text-right">{formatINR(x.employer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <NoteBox>Figures come from the payroll run for the month. A draft run can still change until it is finalized.</NoteBox>
    </div>
  );
}

const KINDS = [
  { id: 'pf', label: 'PF / ECR', reg: 'UAN', files: ['ecr'] },
  { id: 'esi', label: 'ESIC', reg: 'ESI number', files: ['esi'] },
  { id: 'pt', label: 'Professional tax', reg: 'State', files: ['pt'] },
  { id: 'lwf', label: 'LWF', reg: 'State', files: [] },
  { id: 'tds', label: 'TDS', reg: 'PAN', files: ['tds'] },
] as const;
type KindId = (typeof KINDS)[number]['id'];

function Statutory() {
  const [month, setMonth] = useState(currentMonth());
  const [kind, setKind] = useState<KindId>('pf');
  const { run, detail, loading } = useMonthRun(month);
  const k = KINDS.find((x) => x.id === kind)!;
  const slips = useMemo(() => detail.data?.payslips ?? [], [detail.data]);
  const line = (p: (typeof slips)[number], code: string) => p.lines.filter((l) => l.code === code).reduce((n, l) => n + l.amount, 0);
  const rows = useMemo<Row[]>(
    () =>
      slips.map((p) => {
        const tds = p.adjustments.filter((a) => /tds|income tax/i.test(a.label)).reduce((n, a) => n + a.amount, 0);
        const [emp, er, reg] =
          kind === 'pf' ? [line(p, 'EPF'), line(p, 'EPF_ER'), p.ids.uan]
          : kind === 'esi' ? [line(p, 'ESI'), line(p, 'ESI_ER'), p.ids.esiNumber]
          : kind === 'pt' ? [line(p, 'PTAX'), 0, p.workState]
          : kind === 'lwf' ? [line(p, 'LWF'), line(p, 'LWF_ER'), p.workState]
          : [tds, 0, p.ids.pan];
        return { employee: who(p.employeeCode, p.name), registration: reg ?? 'Missing', employee_amount: emp / 100, employer_amount: er / 100 };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slips, kind],
  );
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'registration', label: k.reg },
    { key: 'employee_amount', label: 'Employee amount', align: 'right', sum: true, format: rupees },
    { key: 'employer_amount', label: 'Employer amount', align: 'right', sum: true, format: rupees },
  ];
  return (
    <div className="space-y-4">
      <ReportGrid
        rows={rows}
        columns={columns}
        loading={loading}
        file={`statutory-${kind}-${month}.csv`}
        empty={`No payroll run for ${monthLabel(month)} yet, so there is nothing to report.`}
        toolbar={
          <>
            <MonthStepper month={month} onChange={setMonth} />
            <Select value={kind} onValueChange={(v) => setKind(v as KindId)}>
              <SelectTrigger aria-label="Report" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      {run && k.files.length > 0 && <RunFiles runId={run.id} month={month} kinds={[...k.files]} />}
      <NoteBox>
        This is a working sheet built from the month&apos;s payslips, not a filing format. Use the file buttons for the statutory-style exports, and
        have your CA confirm them before filing.
      </NoteBox>
    </div>
  );
}

function LeaveHistory() {
  const leave = useLeaveSheet(true);
  const reg = useEmployeeRegister();
  const rows = useMemo<Row[]>(() => {
    const people = new Map((reg.data?.rows ?? []).map((r) => [r.userId, r]));
    const out: Row[] = [];
    for (const r of leave.data?.rows ?? []) {
      const code = people.get(r.userId)?.employeeCode ?? null;
      for (const t of leave.data?.types ?? []) out.push({ employee: who(code, r.name), item: `Leave balance · ${t.name}`, value: `${r.balances[t.code] ?? 0} days`, date: '' });
    }
    for (const r of reg.data?.rows ?? []) {
      const e = who(r.employeeCode, r.name);
      if (r.joiningDate) out.push({ employee: e, item: 'Joining', value: r.designation ?? '', date: formatDate(r.joiningDate) });
      if (r.confirmedOn) out.push({ employee: e, item: 'Confirmation', value: '', date: formatDate(r.confirmedOn) });
      if (r.lastWorkingDay) out.push({ employee: e, item: 'Exit', value: r.status === 'EXITED' ? 'Exited' : 'On notice', date: formatDate(r.lastWorkingDay) });
    }
    return out;
  }, [leave.data, reg.data]);
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'item', label: 'Report item' },
    { key: 'value', label: 'Value' },
    { key: 'date', label: 'Date' },
  ];
  return (
    <div className="space-y-4">
      <ReportGrid rows={rows} columns={columns} loading={leave.isPending || reg.isPending} file="leave-and-hr-history.csv" filterBy={[{ key: 'item', label: 'Item' }]} />
      <NoteBox>Promotions and salary revisions are on each person&apos;s profile under History. They are not in this sheet yet.</NoteBox>
    </div>
  );
}
