'use client';

import Link from 'next/link';
import { AccessCard } from '@/components/sign-ins/access-card';
import { useRouter, useSearchParams } from 'next/navigation';
import { MoreHorizontal, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { usePersonTargets } from '@/lib/api/queries';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatINR } from '@/lib/format';
import { DocumentsEditor } from '../onboarding/step-documents';
import { toast } from 'sonner';
import { InlineEdit } from '../onboarding/step-kit';
import { StepEducation } from '../onboarding/step-education';
import { StepPay } from '../onboarding/step-pay';
import { DesignationEditor, StepJob } from '../onboarding/step-job';
import { StepPerson } from '../onboarding/step-person';
import { BankEditor } from './bank-editor';
import { TransferDialog } from './transfer-dialog';
import { HistoryTab } from './history-tab';
import { EmployeePhone } from './employee-phone';
import { EmployeeAccess } from './employee-access';
import { SalaryOverview } from './salary-overview';
import { ProbationCard } from './probation-card';
import { LeaveTab } from './leave-tab';
import { LoansTab } from './loans-tab';
import { PayslipsTab } from './payslips-tab';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpdateEmployee } from '@/lib/api/hr';
import { useMyPermissions } from '@/lib/api/access';
import { useDepartments } from '@/lib/api/hr-departments';
import { useDocuments, useDraftUser } from '@/lib/api/hr-onboarding';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { useAuth } from '@/lib/auth';
import { formatDay } from '@/lib/format';
import { currentMonth, monthLabel, ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';
import { EmployeeHrProfileSheet } from '../employee-hr-profile-sheet';
import { SalaryEditor } from '../salary/employee-salary-sheet';
import { EmployeeRulesSheet } from '../rules/employee-rules';
import { LifecycleSheet } from '../lifecycle/lifecycle';
import { ProfileOvertime } from './profile-overtime';
import { EmployeeSheet } from '../employee-sheet';
import { PasswordDialog, TargetDialog } from '../employee-dialogs';
import { InlineSurfaces } from '../ui/surface';
import { Panel, Pill } from '../ui/primitives';

const TABS = [
  { id: 'overview', label: 'Overview', group: 'Profile' },
  { id: 'personal', label: 'Personal', group: 'Profile' },
  { id: 'job', label: 'Job & rules', group: 'Profile' },
  { id: 'documents', label: 'Documents', group: 'Profile' },
  { id: 'salary', label: 'Salary & bank', group: 'Pay' },
  { id: 'payslips', label: 'Payslips', group: 'Pay' },
  { id: 'loans', label: 'Loans & advances', group: 'Pay' },
  { id: 'target', label: 'Target', group: 'Pay' },
  { id: 'leave', label: 'Leave', group: 'Time' },
  { id: 'history', label: 'History', group: 'Time' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const orDash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));

function Grid({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="mb-1 text-xs font-semibold">{k}</dt>
          <dd className="bg-muted/40 min-h-[2.3125rem] rounded-[7px] border px-2.5 py-2 text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** `/hr/employees/<id>`: one person, by tab. Editors open in the page, under the tab; one-off actions are dialogs. */
export function EmployeeProfilePage({ userId }: { userId: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const { user: me } = useAuth();
  const perms = useMyPermissions();
  const toggleDetails = useUpdateEmployee(userId);
  const user = useDraftUser(userId);
  const profile = useEmployeeProfile(userId);
  const docs = useDocuments(userId);
  const departments = useDepartments();
  const [sheet, setSheet] = useState<'basics' | 'profile' | 'rules' | 'employment' | null>(null);
  const [editing, setEditing] = useState<'person' | 'education' | 'designation' | 'job' | 'bank' | 'salary' | null>(null);
  const [dialog, setDialog] = useState<'password' | 'target' | 'transfer' | null>(null);
  const tabParam = search.get('tab');
  const tab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : 'overview';
  const canEdit = me?.role === 'ADMIN' || perms.data?.employees.level === 'EDIT';
  const canSalary = me?.role === 'ADMIN' || (perms.data?.salary.level !== 'NONE' && perms.data?.salary.scope === 'ALL');
  const canEditSalary = me?.role === 'ADMIN' || perms.data?.salary.level === 'EDIT';

  if (user.isPending || profile.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (user.isError) return <ErrorState error={user.error} onRetry={() => user.refetch()} />;
  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />;
  const u = user.data;
  const p = profile.data;
  const editDetails = canEdit && !!u.detailsOpen;
  const dept = departments.data?.find((d) => d.id === p.departmentId)?.name;
  const go = (t: TabId) => {
    setSheet(null);
    setEditing(null);
    router.replace(`/hr/employees/${userId}?tab=${t}`, { scroll: false });
  };
  const edit = (which: NonNullable<typeof sheet>, label: string) =>
    canEdit && (
      <Button variant="outline" size="sm" onClick={() => setSheet(which)}>
        {label}
      </Button>
    );

  return (
    <PageBody>
      <div>
        <p className="text-muted-foreground mb-3 text-xs">
          <Link href="/hr/employees" className="text-primary">
            Employees
          </Link>{' '}
          › {u.name}
        </p>
        <PageHeader
          title={u.isLead ? `${u.name} · Lead` : u.name}
          description={[p.employeeCode, u.designation ?? ROLE_LABEL[u.role], dept].filter(Boolean).join(' · ') || ROLE_LABEL[u.role]}
          actions={
            <div className="flex items-center gap-2">
              <Pill>{p.status === 'ACTIVE' ? 'Active' : p.status === 'NOTICE' ? 'On notice' : 'Exited'}</Pill>
              {(canEdit || canSalary) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {canSalary && <DropdownMenuItem onSelect={() => go('loans')}>{canEditSalary ? 'Give loan or advance' : 'Loans and advances'}</DropdownMenuItem>}
                    {canEdit && u.attendanceType !== null && <DropdownMenuItem onSelect={() => setDialog('target')}>Set target</DropdownMenuItem>}
                    {canEdit && <DropdownMenuItem onSelect={() => setSheet('rules')}>Attendance and pay rules</DropdownMenuItem>}
                    {canEdit && <DropdownMenuItem onSelect={() => setSheet('employment')}>Resign or leave</DropdownMenuItem>}
                    {canEdit && <DropdownMenuSeparator />}
                    {me?.role === 'ADMIN' && u.role !== 'WORKER' && <DropdownMenuItem onSelect={() => setDialog('password')}>{u.canLogin ? 'Reset password' : 'Create login'}</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          }
        />
      </div>
      <nav aria-label="Employee" className="flex flex-wrap gap-x-5 gap-y-2">
        {(['Profile', 'Pay', 'Time'] as const).map((g) => {
          const tabs = TABS.filter((t) => t.group === g && (g !== 'Pay' || canSalary) && (t.id !== 'target' || u.attendanceType !== null));
          return tabs.length === 0 ? null : (
            <div key={g} className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground mr-0.5 text-xs font-semibold uppercase tracking-wide">{g}</span>
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => go(t.id)}
                  aria-current={t.id === tab ? 'page' : undefined}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-sm transition-colors',
                    t.id === tab ? 'border-[#c6e3d8] bg-accent text-accent-foreground font-medium' : 'text-muted-foreground hover:bg-accent/50 bg-card',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          );
        })}
      </nav>

      <Panel className="space-y-4 p-[18px]">
        {u.attendanceType && !u.onboarding && canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <p className="text-muted-foreground text-sm">
              {u.detailsOpen ? 'Personal, education and job details are open for editing.' : 'Personal, education and job details are locked.'}
            </p>
            {me?.role === 'ADMIN' && (
              <Button variant="outline" size="sm" disabled={toggleDetails.isPending || !!editing}
                onClick={() => toggleDetails.mutate({ detailsOpen: !u.detailsOpen }, {
                  onSuccess: () => toast.success(u.detailsOpen ? 'Employee details closed' : 'Employee details reopened'),
                  onError: (error) => toast.error(error.message),
                })}>
                {u.detailsOpen ? 'Close employee details' : 'Reopen employee details'}
              </Button>
            )}
          </div>
        )}
        {tab === 'overview' && <ProbationCard userId={userId} canEdit={canEdit} compact />}
        {tab === 'overview' && <AccessCard userId={userId} kind="staff" />}
        {tab === 'overview' && (
          <>
            <Grid
              rows={[
                ['Department', orDash(dept)],
                ['Designation', u.designation ?? ROLE_LABEL[u.role]],
                ['Employment type', orDash(p.employmentType)],
                ['Joining date', p.joiningDate ? formatDay(p.joiningDate) : '—'],
              ]}
            />
            <p className="text-muted-foreground text-sm">
              More in{' '}
              {(['personal', 'job', 'documents'] as const).map((t, i) => (
                <span key={t}>
                  {i > 0 && ' · '}
                  <button type="button" className="text-primary" onClick={() => go(t)}>
                    {TABS.find((x) => x.id === t)!.label}
                  </button>
                </span>
              ))}
            </p>
          </>
        )}
        {tab === 'personal' && (
          <>
            <EditableSection
              title="Personal details"
              canEdit={editDetails}
              editing={editDetails && editing === 'person'}
              onEdit={() => setEditing('person')}
              onClose={() => setEditing(null)}
              form={<StepPerson user={u} onSaved={() => (setEditing(null), toast.success('Saved'))} />}
            >
              <Grid
                rows={[
                  ['Full name', u.name],
                  ['Mobile', orDash(u.phone)],
                  ['Alternate mobile', orDash(p.alternateMobile)],
                  ['Email', orDash(p.email)],
                  ['Date of birth', p.dateOfBirth ? formatDay(p.dateOfBirth) : '—'],
                  ['Emergency contact', orDash(p.emergencyName)],
                  ['Emergency mobile', orDash(p.emergencyMobile)],
                  ['Present address', orDash(p.presentAddress)],
                  ['Permanent address', orDash(p.permanentAddress)],
                ]}
              />
            </EditableSection>
            <EditableSection
              title="Education and experience"
              canEdit={editDetails}
              editing={editDetails && editing === 'education'}
              onEdit={() => setEditing('education')}
              onClose={() => setEditing(null)}
              form={<StepEducation userId={userId} next={() => (setEditing(null), toast.success('Saved'))} back={() => setEditing(null)} />}
            >
              <Grid
                rows={[
                  ['Qualification', orDash(p.qualification)],
                  ['Course', orDash(p.course)],
                  ['Passing year', orDash(p.passingYear)],
                  ['Previous employer', orDash(p.previousEmployer)],
                  ['Experience', p.experienceYears === null || p.experienceYears === undefined ? '—' : `${p.experienceYears} years`],
                  ['Skills', orDash(p.skills)],
                ]}
              />
            </EditableSection>
          </>
        )}
        {tab === 'job' && (
          <>
            <ProbationCard userId={userId} canEdit={canEdit} />
            {me?.role === 'ADMIN' && !u.onboarding && u.role !== 'CUSTOMER' && (
              <EmployeePhone key={u.id + u.phone} user={u} exited={p.status === 'EXITED'} />
            )}
            {me?.role === 'ADMIN' && <EmployeeAccess key={u.id + u.role} user={u} />}
            <EditableSection
              title="Designation"
              canEdit={canEdit}
              editing={editing === 'designation'}
              onEdit={() => setEditing('designation')}
              onClose={() => setEditing(null)}
              form={<DesignationEditor user={u} done={() => setEditing(null)} />}
            >
              <p className="text-sm break-words">{u.designation ?? ROLE_LABEL[u.role]}</p>
            </EditableSection>
            <EditableSection
              title="Job details"
              canEdit={editDetails}
              editing={editDetails && editing === 'job'}
              onEdit={() => setEditing('job')}
              onClose={() => setEditing(null)}
              form={<StepJob lockDepartment user={u} userId={userId} next={() => (setEditing(null), toast.success('Saved'))} back={() => setEditing(null)} />}
            >
              <Grid
                rows={[
                  ['CRM role', ROLE_LABEL[u.role]],
                  ['Department', orDash(dept)],
                  ['Reporting manager', orDash(p.reportingManagerName)],
                  ['Employee code', orDash(p.employeeCode)],
                  ['Employment type', orDash(p.employmentType)],
                  ['Joining date', p.joiningDate ? formatDay(p.joiningDate) : '—'],
                  ['Work state', orDash(p.workState)],
                  ['Attendance', u.attendanceType === null ? 'Not tracked' : u.attendanceType === 'GPS' ? 'GPS (phone app)' : 'Biometric machine'],
                  ['Contract ends', p.contractEndsOn ? formatDay(p.contractEndsOn) : '—'],
                ]}
              />
            </EditableSection>
            <div className="flex flex-wrap gap-2">
              {canEdit && p.status !== 'EXITED' && !editing && (
                <Button variant="outline" size="sm" onClick={() => setDialog('transfer')}>Transfer department</Button>
              )}
              {edit('rules', 'Attendance and pay rules')}
              {edit('employment', 'Resign or leave…')}
            </div>
          </>
        )}
        {tab === 'salary' && canSalary && (
          <>
            {editing === 'salary' ? (
              <InlineEdit onCancel={() => setEditing(null)}>
                {u.role === 'WORKER'
                  ? <StepPay user={u} userId={userId} next={() => setEditing(null)} back={() => setEditing(null)} />
                  : <SalaryEditor user={u} onDone={() => setEditing(null)} />}
              </InlineEdit>
            ) : (
              u.role === 'WORKER' ? (
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                  <p>{u.payBasis === 'DAILY' ? 'Daily wages' : 'Fixed monthly pay'} · ₹{u.payBasis === 'DAILY' ? u.dailyRate : u.fixedSalary}</p>
                  {canEditSalary && <Button size="sm" variant="outline" onClick={() => setEditing('salary')}>Edit worker pay</Button>}
                </section>
              ) : <SalaryOverview userId={userId} canEdit={canEditSalary} onEdit={() => setEditing('salary')} />
            )}
            <EditableSection
              title="Bank, IDs and overtime"
              canEdit={canEdit}
              editing={editing === 'bank'}
              onEdit={() => setEditing('bank')}
              onClose={() => setEditing(null)}
              form={<BankEditor worker={u.role === 'WORKER'} userId={userId} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />}
            >
              <Grid
                rows={[
                  ['Bank account name', orDash(p.bankAccountName)],
                  ['IFSC', orDash(p.bankIfsc)],
                  ['PAN', p.pan ? 'On file' : '—'],
                  ['UAN', p.uan ? 'On file' : '—'],
                  ['ESI number', p.esiNumber ? 'On file' : '—'],
                  ['PF member earlier', orDash(p.pfMember)],
                ]}
              />
              <ProfileOvertime userId={userId} overtime={p.overtime} canEdit={false} />
            </EditableSection>
          </>
        )}
        {tab === 'documents' && (canEdit ? <DocumentsEditor userId={userId} /> : <DocumentsList docs={docs.data ?? []} loading={docs.isPending} />)}
        {tab === 'payslips' && canSalary && <PayslipsTab userId={userId} />}
        {tab === 'loans' && canSalary && <LoansTab userId={userId} name={u.name} canEdit={canEditSalary} />}
        {tab === 'target' && u.attendanceType !== null && <TargetTab userId={userId} canEdit={canEdit} onSet={() => setDialog('target')} />}
        {tab === 'leave' && <LeaveTab userId={userId} />}
        {tab === 'history' && <HistoryTab userId={userId} joiningDate={p.joiningDate} canSalary={canSalary} />}
      </Panel>

      <InlineSurfaces>
        {sheet === 'basics' && <EmployeeSheet key="b" user={u} open onOpenChange={(o) => !o && setSheet(null)} />}
        {sheet === 'profile' && <EmployeeHrProfileSheet key="p" user={u} onClose={() => setSheet(null)} />}
        {sheet === 'rules' && <EmployeeRulesSheet key="r" person={{ userId: u.id, name: u.name, weeklyOff: u.weeklyOff ?? null }} onClose={() => setSheet(null)} />}
        {sheet === 'employment' && (
          <LifecycleSheet key="e" person={{ userId: u.id, name: u.name }} canEdit={canEdit} canSettle={canEditSalary} onClose={() => setSheet(null)} />
        )}
      </InlineSurfaces>
      {dialog === 'transfer' && <TransferDialog profile={p} name={u.name} onClose={() => setDialog(null)} />}
      {dialog === 'password' && <PasswordDialog user={u} onClose={() => setDialog(null)} />}
      {dialog === 'target' && <TargetDialog user={u} initialMonth={currentMonth()} onClose={() => setDialog(null)} />}
    </PageBody>
  );
}

function DocumentsList({ docs, loading }: { docs: Array<{ key: string; customName: string | null; typeName: string; number: string | null; files: Array<{ id: string; url: string; label: string }> }>; loading: boolean }) {
  if (loading) return <Skeleton className="h-24 w-full" />;
  if (docs.length === 0) return <p className="text-muted-foreground text-sm">No documents uploaded yet.</p>;
  return (
    <ul className="divide-y text-sm">
      {docs.map((d) => (
        <li key={d.key} className="flex items-center gap-3 py-2.5">
          <span className="flex-1 font-medium">{d.customName ?? d.typeName}</span>
          {d.number && <span className="text-muted-foreground">{d.number}</span>}
          <span className="flex gap-2">
            {d.files.map((f) => (
              <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="text-primary text-xs">
                {f.label}
              </a>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Target against what the person won, for the last 12 months; the current month leads. */
function TargetTab({ userId, canEdit, onSet }: { userId: string; canEdit: boolean; onSet: () => void }) {
  const q = usePersonTargets(userId, 12);
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const [now, ...before] = q.data.months;
  const pct = (m: { target: number | null; achieved: number }) => (m.target ? Math.round((m.achieved / m.target) * 100) : null);
  return (
    <div className="space-y-4">
      {now && (
        <div className="bg-muted/40 max-w-xl space-y-2 rounded-lg border px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium">{monthLabel(now.month)}</p>
            {canEdit && (
              <Button variant="outline" size="sm" onClick={onSet}>
                {now.target ? 'Change target' : 'Set target'}
              </Button>
            )}
          </div>
          <p className="tabular text-2xl font-semibold">
            {formatINR(now.achieved)}
            <span className="text-muted-foreground text-sm font-normal"> won of {now.target ? formatINR(now.target) : 'no target set'}</span>
          </p>
          {now.target ? (
            <div className="bg-border h-2 overflow-hidden rounded-full" role="progressbar" aria-valuenow={Math.min(100, pct(now) ?? 0)} aria-valuemin={0} aria-valuemax={100}>
              <div className="bg-primary h-full" style={{ width: `${Math.min(100, pct(now) ?? 0)}%` }} />
            </div>
          ) : null}
          <p className="text-muted-foreground text-xs">
            {pct(now) !== null ? `${pct(now)}% reached · ` : ''}
            {now.wonCount} lead{now.wonCount === 1 ? '' : 's'} won
          </p>
        </div>
      )}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Earlier months</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead className="text-right">Won</TableHead>
              <TableHead className="text-right">Reached</TableHead>
              <TableHead className="text-right">Leads won</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {before.map((m) => (
              <TableRow key={m.month}>
                <TableCell className="font-medium">{monthLabel(m.month)}</TableCell>
                <TableCell className="tabular text-right">{m.target ? formatINR(m.target) : <span className="text-muted-foreground">Not set</span>}</TableCell>
                <TableCell className="tabular text-right">{formatINR(m.achieved)}</TableCell>
                <TableCell className={`tabular text-right font-medium ${pct(m) !== null && (pct(m) as number) >= 100 ? 'text-emerald-600' : ''}`}>{pct(m) !== null ? `${pct(m)}%` : '—'}</TableCell>
                <TableCell className="tabular text-right">{m.wonCount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-muted-foreground mt-2 text-xs">Won is the value of the latest proposal sent on each lead marked Won in that month.</p>
      </div>
    </div>
  );
}

/** A titled block that shows its fields, and turns into the onboarding form (in the same place) on Edit. */
function EditableSection({ title, canEdit, editing, onEdit, onClose, form, children }: { title: string; canEdit: boolean; editing: boolean; onEdit: () => void; onClose: () => void; form: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {canEdit && !editing && (
          <Button variant="outline" size="sm" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
        )}
      </div>
      {editing ? <InlineEdit onCancel={onClose}>{form}</InlineEdit> : children}
    </section>
  );
}
