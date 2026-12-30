'use client';

import { STAFF_ROLES, type StaffRole, type UserDto } from '@vastu/contracts';
import { KeyRound, MoreHorizontal, Plus, Search, Users } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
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
import { useLoans } from '@/lib/api/hr-loans';
import { useMyPermissions } from '@/lib/api/access';
import { LoansSheet } from './payroll/loans';
import { BulkConfirmDialog, ProbationChip, ProbationDialog, type OverdueRow } from './probation-cell';
import { matchesProbation, probationOf } from '@/lib/hr-probation';
import { useCurrentSalaries } from '@/lib/api/hr-salary';
import { businessDate, formatINR, formatINRShort } from '@/lib/format';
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
import { AccountDialog, DeleteAccountDialog, EditAccountDialog, isLoginOnly } from './account-dialog';
import { DeactivateDialog, PasswordDialog, TargetDialog } from './employee-dialogs';
import { EmployeeSheet } from './employee-sheet';
import { LifecycleAlerts } from './lifecycle/lifecycle';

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
        | 'rules'
        | 'loansSheet'
        | 'probation';
      user: UserDto;
    }
  | { kind: 'add' }
  | { kind: 'account' }
  | { kind: 'editAccount' | 'deleteAccount'; user: UserDto }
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
  const canSalary = me?.role === 'ADMIN' || (perms.data?.salary.level !== undefined && perms.data.salary.level !== 'NONE' && perms.data.salary.scope === 'ALL');
  const canEditSalary = me?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';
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
  const gross = useCurrentSalaries();
  const loans = useLoans({ status: 'ACTIVE' });
  const owed = new Map<string, number>();
  for (const l of loans.data ?? []) owed.set(l.userId, (owed.get(l.userId) ?? 0) + l.outstanding);
  const register = useEmployeeRegister();
  const departmentOf = new Map((register.data?.rows ?? []).map((r) => [r.userId, r.department]));
  const today = businessDate();
  const probationOfUser = (id: string) => {
    const r = register.data?.rows.find((x) => x.userId === id);
    return { info: probationOf({ confirmedOn: r?.confirmedOn ?? null, probationEndsOn: r?.probationEndsOn ?? null }, today), endsOn: r?.probationEndsOn ?? null };
  };
  const canEditEmployees = me?.role === 'ADMIN' || perms.data?.employees.level === 'EDIT';
  // The probation filter works over the whole list (the register supplies the dates), so it is applied here.
  const shownItems = q.data && filters.probation !== 'ALL' ? q.data.items.filter((u) => matchesProbation(filters.probation, probationOfUser(u.id).info)) : null;
  const overdueRows: OverdueRow[] =
    filters.probation === 'OVERDUE' && shownItems
      ? shownItems.flatMap((u) => {
          const x = probationOfUser(u.id);
          return x.endsOn && x.info.days !== null && x.info.days < 0 ? [{ userId: u.id, name: u.name, endsOn: x.endsOn, overdueDays: -x.info.days }] : [];
        })
      : [];
  const [bulk, setBulk] = useState(false);
  const data = q.data && shownItems ? { ...q.data, items: shownItems, total: shownItems.length, totalPages: 1, page: 1 } : q.data;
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
            {(drafts.data?.length ?? 0) > 0 && (
              <Button variant="outline" asChild>
                <Link href="/hr/employees/onboard">Unfinished ({drafts.data!.length})</Link>
              </Button>
            )}
            {/* Login-only accounts are Admin-only: HR never sees this. */}
            {me?.role === 'ADMIN' && (
              <Button variant="outline" onClick={() => setDialog({ kind: 'account' })}>
                <KeyRound /> Add admin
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
      <LifecycleAlerts onOpen={(person) => router.push(`/hr/employees/${person.userId}?tab=job`)} />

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
        <Select value={filters.probation} onValueChange={(v) => setFilters({ probation: v as typeof filters.probation })}>
          <SelectTrigger aria-label="Probation" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any probation</SelectItem>
            <SelectItem value="ON">On probation</SelectItem>
            <SelectItem value="SOON">Ending in 30 days</SelectItem>
            <SelectItem value="OVERDUE">Overdue to confirm</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant={filters.lead ? 'default' : 'outline'}
          aria-pressed={filters.lead}
          onClick={() => setFilters({ lead: !filters.lead })}
        >
          Leads only
        </Button>
        {filtered && (
          <Button variant="ghost" onClick={() => router.replace('/hr/employees', { scroll: false })}>
            Clear
          </Button>
        )}
      </div>

      {canEditEmployees && overdueRows.length > 0 && (
        <div className="bg-warning-soft text-warning flex flex-wrap items-center gap-3 rounded-lg px-3 py-2 text-sm">
          <span className="flex-1">
            {overdueRows.length} {overdueRows.length === 1 ? 'person is' : 'people are'} overdue to confirm. Old records can be marked as completed in one go.
          </span>
          <Button size="sm" variant="outline" onClick={() => setBulk(true)}>
            Mark as completed…
          </Button>
        </div>
      )}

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
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">Phone</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="hidden lg:table-cell">Department</TableHead>
                  <TableHead className="hidden lg:table-cell">Attendance</TableHead>
                  <TableHead className="hidden sm:table-cell text-center">Salary</TableHead>
                  <TableHead className="hidden text-center sm:table-cell">Balance</TableHead>
                  <TableHead className="hidden text-center sm:table-cell">Target</TableHead>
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
                    canManage={me?.role === 'ADMIN' && canManageUser(me.role, u.role)}
                    department={departmentOf.get(u.id) ?? null}
                    probation={probationOfUser(u.id)}
                    canEditEmployees={canEditEmployees}
                    target={targetOf(u.id)?.amount ?? null}
                    structureGross={gross.data?.[u.id] ?? null}
                    balance={owed.get(u.id) ?? 0}
                    onTarget={() => setDialog({ kind: 'target', user: u })}
                    canSalary={canSalary}
                    canEditSalary={canEditSalary}
                    onAction={(kind) => setDialog({ kind, user: u })}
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
      {dialog?.kind === 'account' && <AccountDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'editAccount' && (
        <EditAccountDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'deleteAccount' && (
        <DeleteAccountDialog user={dialog.user} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'target' && (
        <TargetDialog user={dialog.user} initialMonth={month} onClose={() => setDialog(null)} />
      )}
      {bulk && <BulkConfirmDialog rows={overdueRows} onClose={() => setBulk(false)} />}
      {dialog?.kind === 'probation' && (
        <ProbationDialog userId={dialog.user.id} name={dialog.user.name} endsOn={probationOfUser(dialog.user.id).endsOn} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'loansSheet' && (
        <LoansSheet person={{ userId: dialog.user.id, name: dialog.user.name }} canEdit={canEditSalary} onClose={() => setDialog(null)} />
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
  department,
  probation,
  canEditEmployees,
  target,
  structureGross,
  balance,
  onTarget,
  canSalary,
  canEditSalary,
  onAction,
}: {
  u: UserDto;
  isMe: boolean;
  canManage: boolean;
  /** Monthly gross of the salary structure in force today; null when none is set. */
  structureGross: number | null;
  /** Owed on active loans and advances. */
  balance: number;
  /** This month's target in rupees; null when none has been set. */
  target: number | null;
  onTarget: () => void;
  canSalary: boolean;
  canEditSalary: boolean;
  onAction: (kind: 'password' | 'deactivate' | 'editAccount' | 'deleteAccount' | 'loansSheet' | 'probation') => void;
  department: string | null;
  probation: { info: ReturnType<typeof probationOf>; endsOn: string | null };
  canEditEmployees: boolean;
}) {
  const update = useUpdateEmployee(u.id);
  // You can't switch yourself off, and HR can't touch Admin or HR accounts.
  const lockedSwitch = !canManage || isMe || update.isPending;
  return (
    <TableRow className={cn(!u.active && 'text-muted-foreground')}>
      <TableCell>
        {isLoginOnly(u) && canManage ? (
          <button
            type="button"
            onClick={() => onAction('editAccount')}
            className="font-semibold hover:underline"
          >
            {u.name}
          </button>
        ) : (
          <Link href={`/hr/employees/${u.id}`} className="font-semibold hover:underline">
            {u.name}
          </Link>
        )}
        {u.isLead && (
          <span className="bg-primary/10 text-primary ml-2 rounded-full px-1.5 text-xs font-medium">Lead</span>
        )}
        <ProbationChip info={probation.info} endsOn={probation.endsOn} onClick={canEditEmployees ? () => onAction('probation') : undefined} />
        {isMe && <span className="text-muted-foreground ml-1 text-xs">(you)</span>}
        {!u.canLogin && (
          <span className="bg-secondary text-secondary-foreground ml-2 rounded-full px-1.5 text-xs">
            No login
          </span>
        )}
        <span className="tabular text-muted-foreground block text-xs md:hidden">
          {u.phone ? formatPhone(u.phone) : 'No number assigned'}
        </span>
      </TableCell>
      <TableCell className="tabular hidden whitespace-nowrap md:table-cell">
        {u.phone ? formatPhone(u.phone) : 'No number assigned'}
      </TableCell>
      <TableCell>
        {ROLE_LABEL[u.role]}
        {u.customDesignation && <div className="text-muted-foreground text-xs">{u.customDesignation}</div>}
      </TableCell>
      <TableCell className="hidden lg:table-cell">{department ?? '—'}</TableCell>
      <TableCell className="hidden lg:table-cell">
        {u.attendanceType ? ATTENDANCE_LABEL[u.attendanceType] : '—'}
      </TableCell>
      <TableCell className="tabular hidden text-center sm:table-cell">
        {u.role === 'WORKER' && u.payBasis === 'DAILY' ? (
          u.dailyRate === undefined ? '—' : formatINR(u.dailyRate) + ' / day'
        ) : u.role !== 'WORKER' && structureGross !== null ? (
          formatINR(structureGross)
        ) : u.fixedSalary ? (
          formatINR(u.fixedSalary)
        ) : u.fixedSalary === undefined ? (
          '—'
        ) : (
          <span className="text-muted-foreground">Not set</span>
        )}
      </TableCell>
      <TableCell className="tabular hidden text-center sm:table-cell">
        {balance > 0 ? formatINR(balance) : <span className="text-muted-foreground">—</span>}
      </TableCell>
      <TableCell className="tabular hidden text-center sm:table-cell">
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
        <div className="flex items-center justify-end gap-1">
          <Button asChild variant="outline" size="sm">
            <Link href={`/hr/employees/${u.id}`}>Open</Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More for ${u.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-muted-foreground text-xs">Open</DropdownMenuLabel>
              {!isLoginOnly(u) && (
                <>
                  <DropdownMenuItem asChild>
                    <Link href={`/hr/employees/${u.id}?tab=documents`}>Documents</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href={`/hr/employees/${u.id}?tab=leave`}>Leave</Link>
                  </DropdownMenuItem>
                  {canSalary && (
                    <DropdownMenuItem asChild>
                      <Link href={`/hr/employees/${u.id}?tab=payslips`}>Payslips</Link>
                    </DropdownMenuItem>
                  )}
                </>
              )}
              {canEditEmployees && (probation.info.state === 'ON' || probation.info.state === 'SOON' || probation.info.state === 'OVERDUE') && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-muted-foreground text-xs">Probation</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => onAction('probation')}>Confirm or extend probation</DropdownMenuItem>
                </>
              )}
              {(canSalary || u.attendanceType !== null) && !isLoginOnly(u) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-muted-foreground text-xs">Pay</DropdownMenuLabel>
                  {canSalary && (
                    <DropdownMenuItem onSelect={() => onAction('loansSheet')}>
                      {canEditSalary ? 'Give loan or advance' : 'Loans and advances'}
                    </DropdownMenuItem>
                  )}
                  {u.attendanceType !== null && <DropdownMenuItem onSelect={onTarget}>Set target</DropdownMenuItem>}
                </>
              )}
              {canManage && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-muted-foreground text-xs">Account</DropdownMenuLabel>
                  {isLoginOnly(u) && <DropdownMenuItem onSelect={() => onAction('editAccount')}>Edit admin</DropdownMenuItem>}
                  {u.role !== 'WORKER' && <DropdownMenuItem onSelect={() => onAction('password')}>{u.canLogin ? 'Reset password' : 'Create login'}</DropdownMenuItem>}
                  {!isMe && isLoginOnly(u) && (
                    <DropdownMenuItem className="text-danger" onSelect={() => onAction('deleteAccount')}>
                      Delete admin
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  );
}
