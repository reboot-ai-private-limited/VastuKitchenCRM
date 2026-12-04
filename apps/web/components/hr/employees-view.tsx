'use client';

import { STAFF_ROLES, type StaffRole, type UserDto } from '@vastu/contracts';
import { Plus, Search, Tags, Users } from 'lucide-react';
import Link from 'next/link';
import { useDrafts } from '@/lib/api/hr-onboarding';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useEmployeeRegister } from '@/lib/api/hr-reports';
import { EMPLOYEE_PAGE_SIZE, useEmployees, useStaffOptions, useTargets, useUpdateEmployee } from '@/lib/api/hr';
import { StatCard } from '@/components/common/stat-card';
import { useAuth } from '@/lib/auth';
import { useMyPermissions } from '@/lib/api/access';
import { formatINR, formatINRShort } from '@/lib/format';
import {
  ATTENDANCE_LABEL,
  DEFAULT_EMPLOYEE_FILTERS,
  ROLE_LABEL,
  canManageUser,
  currentMonth,
  employeeFiltersToSearch,
  parseEmployeeFilters,
  type EmployeeFilters,
} from '@/lib/hr';
import { formatPhone } from '@/lib/leads';
import { cn } from '@/lib/utils';
import { DeactivateDialog, PasswordDialog, TargetDialog } from './employee-dialogs';
import { EmployeeSheet } from './employee-sheet';
import { EmployeeHrProfileSheet } from './employee-hr-profile-sheet';
import { EmployeeSalarySheet } from './salary/employee-salary-sheet';
import { LifecycleAlerts, LifecycleSheet } from './lifecycle/lifecycle';
import { LoansSheet } from './payroll/loans';
import { EmployeeRulesSheet } from './rules/employee-rules';

const ALL = '__all__';

type Dialog =
  | {
      kind:
        | 'edit'
        | 'password'
        | 'deactivate'
        | 'target'
        | 'profile'
        | 'salary'
        | 'employment'
        | 'loans'
        | 'rules';
      user: UserDto;
    }
  | { kind: 'add' }
  | null;

/** Headcount at a glance: from the active staff (a company's worth fits one page of 100). */
function EmployeeKpis({ draftCount }: { draftCount: number }) {
  const q = useStaffOptions();
  const people = q.data?.items ?? [];
  const count = (f: (u: (typeof people)[number]) => boolean) => people.filter(f).length;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <StatCard label="Active" value={q.data?.total ?? '—'} loading={q.isPending} />
      <StatCard label="Salaried" value={count((u) => u.employmentType === 'SALARIED')} loading={q.isPending} />
      <StatCard label="Contractual" value={count((u) => u.employmentType === 'CONTRACTUAL')} loading={q.isPending} />
      <StatCard label="App logins" value={count((u) => u.canLogin)} loading={q.isPending} />
      <StatCard label="Onboarding drafts" value={draftCount} href="/hr/employees/onboard" />
    </div>
  );
}

export function EmployeesView() {
  const router = useRouter();
  const drafts = useDrafts();
  const params = useSearchParams();
  const { user: me } = useAuth();
  const perms = useMyPermissions();
  const canSeeSalary =
    me?.role === 'ADMIN' ||
    (perms.data?.salary.level !== 'NONE' && perms.data?.salary.scope === 'ALL');
  const canEditSalary = me?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';
  const canEditEmployees = me?.role === 'ADMIN' || perms.data?.employees.level === 'EDIT';
  const [employment, setEmployment] = useState<{ userId: string; name: string } | null>(null);
  const filters = useMemo(() => parseEmployeeFilters(params), [params]);
  const [dialog, setDialog] = useState<Dialog>(null);

  const setFilters = useCallback(
    (patch: Partial<EmployeeFilters>) =>
      router.replace(`/hr/employees${employeeFiltersToSearch({ ...filters, page: 1, ...patch })}`, {
        scroll: false,
      }),
    [filters, router],
  );

  // Typing waits a moment before it reaches the URL. The draft only counts while the URL still holds
  // the value it was typed over, so Clear and back/forward win.
  const [draft, setDraft] = useState<{ value: string; from: string } | null>(null);
  const text = draft && draft.from === filters.search ? draft.value : filters.search;
  useEffect(() => {
    if (!draft || draft.from !== filters.search || draft.value.trim() === filters.search) return;
    const t = setTimeout(() => setFilters({ search: draft.value.trim() }), 350);
    return () => clearTimeout(t);
  }, [draft, filters.search, setFilters]);

  const month = currentMonth();
  const targets = useTargets(month);
  const targetOf = (id: string) => targets.data?.rows.find((r) => r.userId === id);
  const q = useEmployees(filters);
  const register = useEmployeeRegister();
  const departmentOf = new Map((register.data?.rows ?? []).map((r) => [r.userId, r.department]));
  const data = q.data;
  const filtered =
    JSON.stringify({ ...filters, page: 1 }) !== JSON.stringify(DEFAULT_EMPLOYEE_FILTERS);

  return (
    <PageBody>
      <PageHeader
        title="Employees"
        description={
          data
            ? `${data.total} ${data.total === 1 ? 'person' : 'people'}${filtered ? ' match your filters' : ''}`
            : undefined
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/hr/masters?section=designations">
                <Tags /> Designations
              </Link>
            </Button>
            {(drafts.data?.length ?? 0) > 0 && (
              <Button variant="outline" asChild>
                <Link href="/hr/employees/onboard">Unfinished ({drafts.data!.length})</Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/hr/employees/onboard">
                <Plus /> Add employee
              </Link>
            </Button>
          </>
        }
      />
      <EmployeeKpis draftCount={drafts.data?.length ?? 0} />
      <LifecycleAlerts onOpen={setEmployment} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search employees"
            placeholder="Search name or phone"
            className="pl-8"
            value={text}
            onChange={(e) => setDraft({ value: e.target.value, from: filters.search })}
          />
        </div>
        <Select
          value={filters.role ?? ALL}
          onValueChange={(v) => setFilters({ role: v === ALL ? null : (v as StaffRole) })}
        >
          <SelectTrigger aria-label="Role" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All roles</SelectItem>
            {STAFF_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.active === null ? ALL : String(filters.active)}
          onValueChange={(v) => setFilters({ active: v === ALL ? null : v === 'true' })}
        >
          <SelectTrigger aria-label="Active" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Active and not</SelectItem>
            <SelectItem value="true">Active</SelectItem>
            <SelectItem value="false">Deactivated</SelectItem>
          </SelectContent>
        </Select>
        {filtered && (
          <Button variant="ghost" onClick={() => router.replace('/hr/employees', { scroll: false })}>
            Clear
          </Button>
        )}
      </div>

      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isError && !data ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title={filtered ? 'No one matches these filters' : 'No employees yet'}
            action={
              filtered ? (
                <Button
                  variant="outline"
                  onClick={() => router.replace('/hr/employees', { scroll: false })}
                >
                  Clear filters
                </Button>
              ) : (
                <Button asChild>
                  <Link href="/hr/employees/onboard">
                    <Plus /> Add employee
                  </Link>
                </Button>
              )
            }
          />
        ) : data ? (
          <>
            <Table className={cn(q.isPlaceholderData && 'opacity-60 transition-opacity')}>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="hidden lg:table-cell">Department</TableHead>
                  <TableHead className="hidden md:table-cell">Designation</TableHead>
                  <TableHead className="hidden lg:table-cell">Attendance</TableHead>
                  <TableHead className="hidden sm:table-cell text-right">Salary</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Target</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead className="w-px whitespace-nowrap">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((u) => (
                  <EmployeeRow
                    key={u.id}
                    u={u}
                    isMe={u.id === me?.id}
                    canManage={canManageUser(me?.role, u.role)}
                    canSalary={canSeeSalary}
                    department={departmentOf.get(u.id) ?? null}
                    target={targetOf(u.id)?.amount ?? null}
                    onTarget={() => setDialog({ kind: 'target', user: u })}
                    onAction={(kind) =>
                      kind === 'employment'
                        ? setEmployment({ userId: u.id, name: u.name })
                        : setDialog({ kind, user: u })
                    }
                  />
                ))}
              </TableBody>
            </Table>
            {data.totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5">
                <p className="text-muted-foreground tabular text-xs">
                  {(data.page - 1) * EMPLOYEE_PAGE_SIZE + 1}–
                  {Math.min(data.page * EMPLOYEE_PAGE_SIZE, data.total)} of {data.total}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.page <= 1}
                    onClick={() => setFilters({ page: data.page - 1 })}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.page >= data.totalPages}
                    onClick={() => setFilters({ page: data.page + 1 })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Keyed so each open starts from that person's current values, never the last form's leftovers. */}
      {dialog?.kind === 'add' && (
        <EmployeeSheet key="add" user={null} open onOpenChange={(o) => !o && setDialog(null)} />
      )}
      {dialog?.kind === 'edit' && (
        <EmployeeSheet
          key={dialog.user.id}
          user={dialog.user}
          open
          onOpenChange={(o) => !o && setDialog(null)}
        />
      )}
      {dialog?.kind === 'target' && (
        <TargetDialog user={dialog.user} initialMonth={month} onClose={() => setDialog(null)} />
      )}
      {employment && (
        <LifecycleSheet
          key={employment.userId}
          person={employment}
          canEdit={canEditEmployees}
          canSettle={canEditSalary}
          onClose={() => setEmployment(null)}
        />
      )}
      {dialog?.kind === 'rules' && (
        <EmployeeRulesSheet
          key={dialog.user.id}
          person={{ userId: dialog.user.id, name: dialog.user.name }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'loans' && (
        <LoansSheet
          key={dialog.user.id}
          person={{ userId: dialog.user.id, name: dialog.user.name }}
          canEdit={canEditSalary}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'salary' && (
        <EmployeeSalarySheet
          key={dialog.user.id}
          user={dialog.user}
          canEdit={canEditSalary}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'profile' && (
        <EmployeeHrProfileSheet
          key={dialog.user.id}
          user={dialog.user}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'password' && (
        <PasswordDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'deactivate' && (
        <DeactivateDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
    </PageBody>
  );
}

function EmployeeRow({
  u,
  isMe,
  canManage,
  canSalary,
  department,
  target,
  onTarget,
  onAction,
}: {
  u: UserDto;
  isMe: boolean;
  canManage: boolean;
  /** This month's target in rupees; null when none has been set. */
  target: number | null;
  onTarget: () => void;
  onAction: (
    kind:
      'edit' | 'password' | 'deactivate' | 'profile' | 'salary' | 'employment' | 'loans' | 'rules',
  ) => void;
  canSalary: boolean;
  department: string | null;
}) {
  const update = useUpdateEmployee(u.id);
  // You can't switch yourself off, and HR can't touch Admin or HR accounts.
  const lockedSwitch = !canManage || isMe || update.isPending;
  const actions = [
    ...(canManage
      ? [
          { label: 'Edit', onClick: () => onAction('edit') },
          { label: 'HR profile', onClick: () => onAction('profile') },
          { label: 'Employment', onClick: () => onAction('employment') },
          { label: 'Rules for them', onClick: () => onAction('rules') },
          { label: u.canLogin ? 'Password' : 'Create login', onClick: () => onAction('password') },
        ]
      : []),
    ...(canSalary
      ? [
          { label: 'Salary', onClick: () => onAction('salary') },
          { label: 'Loans', onClick: () => onAction('loans') },
        ]
      : []),
    ...(u.attendanceType !== null ? [{ label: 'Target', onClick: onTarget }] : []),
  ];
  return (
    <TableRow className={cn(!u.active && 'text-muted-foreground')}>
      <TableCell>
        <Link href={`/hr/employees/${u.id}`} className="font-semibold hover:underline">
          {u.name}
        </Link>
        {isMe && <span className="text-muted-foreground ml-1 text-xs">(you)</span>}
        <span className="tabular text-muted-foreground block text-xs">
          {formatPhone(u.phone)}
          {!u.canLogin && (
            <span className="bg-secondary text-secondary-foreground ml-2 rounded-full px-1.5">
              No login
            </span>
          )}
        </span>
      </TableCell>
      <TableCell>{ROLE_LABEL[u.role]}</TableCell>
      <TableCell className="hidden lg:table-cell">{department ?? '—'}</TableCell>
      <TableCell className="hidden md:table-cell">{u.designation ?? '—'}</TableCell>
      <TableCell className="hidden lg:table-cell">
        {u.attendanceType ? ATTENDANCE_LABEL[u.attendanceType] : '—'}
      </TableCell>
      <TableCell className="tabular hidden text-right sm:table-cell">
        {u.fixedSalary !== undefined ? formatINR(u.fixedSalary) : '—'}
      </TableCell>
      <TableCell className="tabular hidden text-right sm:table-cell">
        {u.attendanceType === null ? (
          '—'
        ) : (
          <button
            type="button"
            onClick={onTarget}
            title="Set monthly target"
            className="hover:bg-muted focus-visible:ring-ring -mx-1.5 rounded px-1.5 py-0.5 focus-visible:ring-2 focus-visible:outline-none"
          >
            {target ? formatINRShort(target) : <span className="text-muted-foreground">Set</span>}
          </button>
        )}
      </TableCell>
      <TableCell>
        <Switch
          aria-label={`${u.name} is active`}
          checked={u.active}
          disabled={lockedSwitch}
          onCheckedChange={(on) => {
            if (!on) return onAction('deactivate'); // confirm first: it signs them out
            update.mutate(
              { active: true },
              {
                onSuccess: () => toast.success(`${u.name} reactivated`),
                onError: (e) =>
                  toast.error(e instanceof ApiError ? e.message : 'Couldn’t reactivate.'),
              },
            );
          }}
        />
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-2 text-sm whitespace-nowrap">
          {actions.map((a, i) => (
            <Fragment key={a.label}>
              {i > 0 && (
                <span aria-hidden className="text-muted-foreground/50">
                  |
                </span>
              )}
              <button
                type="button"
                onClick={a.onClick}
                className="text-primary cursor-pointer hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {a.label}
              </button>
            </Fragment>
          ))}
        </div>
      </TableCell>
    </TableRow>
  );
}
