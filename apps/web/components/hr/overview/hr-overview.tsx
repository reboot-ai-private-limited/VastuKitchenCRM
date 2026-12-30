'use client';

import Link from 'next/link';
import type { LifecycleAlertDto } from '@vastu/contracts';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { useBoard, useEmployees } from '@/lib/api/hr';
import { useLeaveRequests } from '@/lib/api/hr-leave';
import { useLifecycleAlerts } from '@/lib/api/hr-lifecycle';
import { useDrafts } from '@/lib/api/hr-onboarding';
import { businessDate } from '@/lib/format';
import { DEFAULT_EMPLOYEE_FILTERS } from '@/lib/hr';
import { SettlementShortcut } from '../lifecycle/lifecycle';
import { ListRow, NoteBox, Panel } from '../ui/primitives';

const ALERT_TEXT: Record<LifecycleAlertDto['kind'], string> = {
  PROBATION_ENDING: 'Probation ending',
  PROBATION_OVERDUE: 'Probation overdue',
  CONTRACT_ENDING: 'Contract ending',
  LEAVING: 'Leaving soon',
  SETTLEMENT_DUE: 'Settlement due',
};

/** What HR needs to look at today. A dashboard only: every row links to where it is handled. */
export function HrOverview() {
  const today = businessDate();
  const board = useBoard(today);
  const staff = useEmployees({ ...DEFAULT_EMPLOYEE_FILTERS, active: true });
  const pendingLeave = useLeaveRequests('inbox', 'PENDING');
  const drafts = useDrafts();
  const alerts = useLifecycleAlerts();

  const rows: Array<{ what: string; count: number; to: string; owner: string }> = [
    { what: 'Missing punch-out', count: board.data?.counts.missingOut ?? 0, to: '/hr/attendance', owner: 'HR' },
    { what: 'Leave requests', count: pendingLeave.data?.length ?? 0, to: '/hr/leave', owner: 'Team lead / HR' },
    { what: 'Onboarding drafts', count: drafts.data?.length ?? 0, to: '/hr/employees/onboard', owner: 'HR' },
    { what: 'Probation, contract and exit alerts', count: alerts.data?.length ?? 0, to: '/hr/employees', owner: 'HR' },
  ];

  if (board.isError) return <ErrorState error={board.error} onRetry={() => void board.refetch()} />;

  return (
    <PageBody>
      <PageHeader title="HR overview" description="Everything HR needs to review today." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Employees" value={staff.data?.total ?? '—'} href="/hr/employees" loading={staff.isPending} />
        <StatCard label="Present today" value={board.data?.counts.present ?? '—'} href="/hr/attendance" loading={board.isPending} />
        <StatCard label="Absent today" value={board.data?.counts.absent ?? '—'} href="/hr/attendance" loading={board.isPending} />
        <StatCard
          label="Pending approvals"
          value={board.isPending || pendingLeave.isPending ? '—' : (board.data?.counts.missingOut ?? 0) + (pendingLeave.data?.length ?? 0)}
          sub="Punches and leave"
          loading={board.isPending || pendingLeave.isPending}
        />
      </div>
      <section className="bg-card overflow-hidden rounded-xl border">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Action needed</h2>
        <ul className="divide-y text-sm">
          {rows.map((r) => (
            <li key={r.what}>
              <Link href={r.to} className="hover:bg-muted/50 flex items-center gap-3 px-4 py-3">
                <span className="flex-1">{r.what}</span>
                <span className="text-muted-foreground hidden text-xs sm:inline">{r.owner}</span>
                <span className="tabular w-8 text-right font-semibold">{r.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <Panel>
        <ListRow title="Employees" sub={`${staff.data?.total ?? '—'} active staff.`} href="/hr/employees" />
        <ListRow title="Attendance corrections" sub="Handle missing punches and manual site attendance." href="/hr/attendance?tab=corrections" />
        <ListRow title="Leave approvals" sub="Review requests before payroll." href="/hr/leave" />
        <ListRow title="Overtime" sub="Review extra hours detected from attendance." href="/hr/overtime" />
        <ListRow title="Payroll" sub="Run, review and pay monthly salaries." href="/hr/payroll" />
      </Panel>
      <NoteBox>Dashboard only; the sales and operations overview is separate.</NoteBox>
      {(alerts.data?.length ?? 0) > 0 && (
        <section className="bg-card overflow-hidden rounded-xl border">
          <h2 className="border-b px-4 py-3 text-sm font-semibold">Coming up</h2>
          <ul className="divide-y text-sm">
            {alerts.data!.slice(0, 8).map((a) => (
              <li key={`${a.userId}-${a.kind}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="flex-1">{a.name}</span>
                <span className="text-muted-foreground">{ALERT_TEXT[a.kind]}</span>
                <span className="tabular text-muted-foreground text-xs">{a.date}</span>
                {(a.kind === 'LEAVING' || a.kind === 'SETTLEMENT_DUE') && <SettlementShortcut userId={a.userId} />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageBody>
  );
}
