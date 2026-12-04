'use client';

import { useQueries } from '@tanstack/react-query';
import type { PayrollRunDetailDto } from '@vastu/contracts';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { api } from '@/lib/api/client';
import { usePayrollRuns } from '@/lib/api/hr-payroll';
import { monthLabel } from '@/lib/hr';
import type { Column, Row } from '@/lib/hr-report-grid';
import { rupeesOf } from '@/lib/hr-salary';
import { ReportGrid } from '../reports/report-grid';
import { ListRow, Panel } from '../ui/primitives';

const STATUS = { DRAFT: 'Draft', FINALIZED: 'Finalized', PAID: 'Paid' } as const;

/** `/hr/payslips` for HR (prototype screen 9): everyone's payslips for finalized months. */
export function AllPayslips() {
  const runs = usePayrollRuns();
  const done = (runs.data ?? []).filter((r) => r.status !== 'DRAFT');
  const details = useQueries({
    queries: done.map((r) => ({
      queryKey: ['hr', 'payroll', 'run', r.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => api<PayrollRunDetailDto>(`/hr/payroll/runs/${r.id}`, { signal }),
    })),
  });
  const loading = runs.isPending || details.some((d) => d.isPending);
  const slips = details.flatMap((d) => d.data?.payslips ?? []);
  const rows: Row[] = slips
        .slice()
        .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name))
        .map((p) => ({
          employee: p.employeeCode ? `${p.employeeCode} · ${p.name}` : p.name,
          month: monthLabel(p.month),
          net: p.totals.net / 100,
          status: STATUS[p.status],
          _id: p.id,
        }));
  const columns: Column[] = [
    { key: 'employee', label: 'Employee' },
    { key: 'month', label: 'Month' },
    { key: 'net', label: 'Net pay', align: 'right', format: (v) => (typeof v === 'number' ? rupeesOf(Math.round(v * 100)) : '') },
    { key: 'status', label: 'Status' },
  ];
  return (
    <PageBody>
      <PageHeader title="Payslips" description="Employee-wise monthly payslips." />
      <ReportGrid
        rows={rows}
        columns={columns}
        loading={loading}
        file="payslips.csv"
        rowHref={(r) => `/hr/payslips/${String(r['_id'])}`}
        filterBy={[
          { key: 'month', label: 'Month' },
          { key: 'status', label: 'Status' },
        ]}
        empty="No payslips yet. They appear once a month's payroll is finalized."
      />
      <Panel>
        <ListRow lead="9.1" title="Payslip preview" sub="Open any row to see the payslip, ready to print or save as PDF." href={rows[0] ? `/hr/payslips/${String(rows[0]['_id'])}` : undefined} />
      </Panel>
    </PageBody>
  );
}
