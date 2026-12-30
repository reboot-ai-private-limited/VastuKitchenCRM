'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { stateLabel } from '@vastu/contracts';
import type {
  AttendanceType,
  EmploymentType,
  StaffRole,
  UpdateEmployeeProfileBodyDto,
  UserDto,
} from '@vastu/contracts';
import { StatePicker } from '@/components/common/state-picker';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useUpdateEmployee } from '@/lib/api/hr';
import { useHrPolicies } from '@/lib/api/hr-settings';
import { addMonths } from '@/lib/hr-probation';
import { useDepartments } from '@/lib/api/hr-departments';
import {
  useEmployeeProfile,
  useNextEmployeeCode,
  useSaveEmployeeProfile,
} from '@/lib/api/hr-settings';
import { useAuth } from '@/lib/auth';
import { businessDate } from '@/lib/format';
import { ATTENDANCE_LABEL, ROLE_LABEL, assignableRoles } from '@/lib/hr';
import { BiometricMachine } from '@/components/hr/biometric/biometric-card';
import { useDevices, useEmployeeBiometric, useLocations, useSetEmployeeBiometric } from '@/lib/api/hr-biometric';
import { PersonRules } from '@/components/hr/rules/person-rules';
import { Field, type StepProps } from './field';
import { ErrorBanner, FormSection, StepFooter } from './step-kit';

/** Step 3 (prototype 4.2.3): job details, how attendance is tracked, and the rules they start with. */
function DesignationField({ value, setValue, fallback }: {
  value: string;
  setValue: (value: string) => void;
  fallback: string;
}) {
  return (
    <Field id="job-designation" label="Designation" hint="Leave blank to display the CRM role.">
      <Input id="job-designation" maxLength={100} value={value} placeholder={fallback}
        onChange={(event) => setValue(event.target.value)} />
    </Field>
  );
}

export function DesignationEditor({ user, done }: { user: UserDto; done: () => void }) {
  const [title, setTitle] = useState(user.customDesignation ?? '');
  const update = useUpdateEmployee(user.id);
  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      update.mutate({ customDesignation: title.trim() || null }, {
        onSuccess: () => { toast.success('Designation saved'); done(); },
      });
    }}>
      <DesignationField value={title} setValue={setTitle} fallback={ROLE_LABEL[user.role]} />
      {update.error && <p role="alert" className="text-danger text-sm">{update.error.message}</p>}
      <StepFooter busy={update.isPending} />
    </form>
  );
}

export function StepJob({ user, ...nav }: StepProps & { lockDepartment?: boolean; user: UserDto }) {
  const profile = useEmployeeProfile(user.id);
  if (profile.isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;
  return <JobForm user={user} initial={profile.data ?? null} {...nav} />;
}

function JobForm({
  lockDepartment,
  user,
  initial,
  next,
  back,
}: StepProps & { lockDepartment?: boolean; user: UserDto; initial: Record<string, unknown> | null }) {
  const { user: me } = useAuth();
  const update = useUpdateEmployee(user.id);
  const saveProfile = useSaveEmployeeProfile(user.id);
  const roles = assignableRoles(me?.role);
  // The placeholder role of a fresh draft is not a choice: an Admin must select it.
  const [role, setRole] = useState<StaffRole | ''>(
    user.rolePending ? '' : (user.role as StaffRole),
  );
  const [title, setTitle] = useState(user.customDesignation ?? '');
  const [isLead, setIsLead] = useState(user.isLead);
  const [employment, setEmployment] = useState<EmploymentType>(user.employmentType);
  const [attendance, setAttendance] = useState<AttendanceType>(user.attendanceType ?? 'GPS');
  const [joining, setJoining] = useState(
    (initial?.['joiningDate'] as string | null) ?? businessDate(),
  );
  const [contractEnds, setContractEnds] = useState((initial?.['contractEndsOn'] as string | null) ?? '');
  const locations = useLocations();
  const bio = useEmployeeBiometric(user.id);
  const setBio = useSetEmployeeBiometric(user.id);
  const locationId = bio.data?.locationId ?? '';
  const savedEnds = (initial?.['probationEndsOn'] as string | null) ?? '';
  const alreadyConfirmed = !!initial?.['confirmedOn'];
  // The company rule: months from the joining date. Shown as the date until someone types another.
  const policies = useHrPolicies();
  const ruleMonths = (policies.data?.find((p) => p.type === 'probation')?.current as { months?: number } | undefined)?.months ?? 0;
  const ruleEnds = joining && ruleMonths > 0 ? addMonths(joining, ruleMonths) : '';
  const [typedEnds, setProbationEnds] = useState<string | null>(null);
  const probationEnds = typedEnds ?? (savedEnds || ruleEnds);
  // Once saved, preserve both an explicit opt-out and an overdue probation.
  const [tick, setTick] = useState<boolean | null>(null);
  const onProbation = tick ?? (!alreadyConfirmed && (initial?.['joiningDate'] ? !!savedEnds : !!probationEnds && probationEnds >= businessDate()));
  const [workState, setWorkState] = useState((initial?.['workState'] as string | null) ?? '');
  // null = not touched: the box shows the suggested next code until the person types.
  const [typedCode, setCode] = useState<string | null>(
    (initial?.['employeeCode'] as string | null) ?? null,
  );
  const suggestion = useNextEmployeeCode(typedCode === null);
  const code = typedCode ?? suggestion.data?.code ?? '';
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const departments = useDepartments();
  const [departmentId, setDepartmentId] = useState((initial?.['departmentId'] as string | null) ?? '');
  // A department picked by hand is not replaced when the role changes.
  const [deptTouched, setDeptTouched] = useState(!!initial?.['departmentId']);
  const [attendanceTouched, setAttendanceTouched] = useState(!!initial?.['joiningDate']);
  const devices = useDevices();
  const busy = update.isPending || saveProfile.isPending;
  async function persist(): Promise<boolean> {
    setBanner(null);
    const problems: Record<string, string> = {};
    if (!role) problems['role'] = me?.role === 'ADMIN' ? 'Choose a role.' : 'Ask an Admin to select the CRM role first.';
    if (!joining) problems['joiningDate'] = 'Add the joining date.';
    setErrors(problems);
    if (Object.keys(problems).length) return false;
    try {
      await update.mutateAsync({
        ...(me?.role === 'ADMIN' && (user.rolePending || role !== user.role) && { role: role as StaffRole }),
        ...(me?.role === 'ADMIN' && isLead !== user.isLead && { isLead }),
        ...(!lockDepartment && { customDesignation: title.trim() || null }),
        employmentType: employment,
        attendanceType: attendance,
      });
      const body: Record<string, unknown> = {
        joiningDate: joining,
        // Empty = worked out from the company rule (an old joiner's is saved as completed); the box says none at all.
        // Not on probation = none at all, so it can never turn overdue. A completed one is left as it is.
        ...(employment !== 'SALARIED'
          ? { probationEndsOn: null }
          : onProbation
            ? { probationEndsOn: probationEnds || undefined }
            : tick === null && alreadyConfirmed
              ? {}
              : { probationEndsOn: null }),
        contractEndsOn: employment === 'CONTRACTUAL' ? contractEnds || null : null,
        workState: workState.trim() || null,
        employeeCode: code.trim() || null,
        ...(!lockDepartment && { departmentId: departmentId || null }),
      };
      await saveProfile.mutateAsync(body as UpdateEmployeeProfileBodyDto);
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        setBanner(Object.keys(err.fieldErrors).length ? 'Fix the marked fields.' : err.message);
      } else setBanner('Something went wrong. Please try again.');
      return false;
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await persist()) {
      toast.success('Saved');
      next();
    }
  }

  function pickRole(r: StaffRole) {
    setRole(r);
    if (r === 'WORKER') {
      setAttendance('BIOMETRIC');
      setEmployment('CONTRACTUAL');
      setIsLead(false);
    }
    const home = (departments.data ?? []).find((d) => d.active && d.roles.includes(r));
    if (!lockDepartment && home && !deptTouched) setDepartmentId(home.id);
  }
  // The place sets the state (professional tax follows it) and, where it has machines, how attendance is tracked.
  function pickLocation(id: string) {
    setBio.mutate({ locationId: id || null }, { onError: fail });
    const place = (locations.data ?? []).find((l) => l.id === id);
    if (place?.state) setWorkState(place.state);
    if (id && !attendanceTouched && (devices.data ?? []).some((d) => d.locationId === id))
      setAttendance('BIOMETRIC');
  }
  const place = (locations.data ?? []).find((l) => l.id === locationId);
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong.');
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <ErrorBanner text={banner} />
      <FormSection title="Job details">
        <Field id="job-employment" label="Employment type">
          <Select disabled={role === 'WORKER'} value={employment} onValueChange={(v) => setEmployment(v as EmploymentType)}>
            <SelectTrigger id="job-employment" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="SALARIED">Salaried: monthly CTC, leave, probation, statutory deductions</SelectItem>
              <SelectItem value="CONTRACTUAL">Contractual: by the day or a flat monthly amount</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field id="job-department" label="Department" hint={lockDepartment ? "Use Transfer department in Job & rules." : ""}>
          <Select
            disabled={!!lockDepartment}
            value={departmentId || 'none'}
            onValueChange={(v) => {
              setDeptTouched(true);
              setDepartmentId(v === 'none' ? '' : v);
            }}
          >
            <SelectTrigger id="job-department" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not set</SelectItem>
              {(departments.data ?? [])
                .filter((d) => d.active || d.id === departmentId)
                .map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="job-role" label="CRM role *" error={errors['role']} hint="Controls what they can open in the app.">
          <Select disabled={me?.role !== 'ADMIN'} value={role} onValueChange={(v) => pickRole(v as StaffRole)}>
            <SelectTrigger id="job-role" className="w-full" aria-invalid={!!errors['role']}>
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABEL[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {!lockDepartment && (
          <DesignationField value={title} setValue={setTitle} fallback={role ? ROLE_LABEL[role] : ''} />
        )}
        <Field id="job-joining" label="Joining date *" error={errors['joiningDate']}>
          <Input id="job-joining" type="date" value={joining} onChange={(e) => setJoining(e.target.value)} />
        </Field>
        <Field id="job-code" label="Employee code" error={errors['employeeCode']} hint="The next free code. Change it if you like.">
          <Input id="job-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <Field id="job-location" label="Location" hint="Where they work. Its state and machines are filled in.">
          <Select value={locationId || 'none'} onValueChange={(v) => pickLocation(v === 'none' ? '' : v)}>
            <SelectTrigger id="job-location" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not set</SelectItem>
              {(locations.data ?? [])
                .filter((l) => l.active)
                .map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
        {place?.state ? (
          <p className="text-muted-foreground self-end pb-2 text-xs">
            Professional tax state: <span className="text-foreground font-medium">{stateLabel(place.state)}</span> (from the location)
          </p>
        ) : (
          <Field id="job-state" label="Work state" error={errors['workState']} hint="Professional tax follows it.">
            <StatePicker id="job-state" value={workState} onChange={setWorkState} clearable />
          </Field>
        )}
        {employment === 'CONTRACTUAL' ? (
          <Field id="job-contract-end" label="Contract end" error={errors['contractEndsOn']}>
            <Input id="job-contract-end" type="date" value={contractEnds} onChange={(e) => setContractEnds(e.target.value)} />
          </Field>
        ) : (
          <div className="space-y-2 sm:col-span-2">
            <div className="flex items-center gap-2">
              <Checkbox id="job-on-probation" checked={onProbation} onCheckedChange={(c) => setTick(c === true)} />
              <Label htmlFor="job-on-probation">On probation</Label>
              <span className="text-muted-foreground text-xs">
                {alreadyConfirmed && !onProbation ? 'Probation already completed.' : 'Leave it unticked for someone who is already confirmed.'}
              </span>
            </div>
            {onProbation && (
              <Field
                id="job-probation"
                label="Probation ends on"
                hint={
                  probationEnds && probationEnds < businessDate()
                    ? 'This date has passed, so they will show as overdue until confirmed. Untick “On probation” if this is an old record.'
                    : ruleMonths > 0 && probationEnds === ruleEnds
                      ? `Company rule: ${ruleMonths} ${ruleMonths === 1 ? 'month' : 'months'} from the joining date. Change it if needed.`
                      : ruleMonths > 0
                        ? `Company rule is ${ruleMonths} ${ruleMonths === 1 ? 'month' : 'months'} (${ruleEnds}).`
                        : 'Pick the date probation ends.'
                }
              >
                <Input id="job-probation" type="date" value={probationEnds} onChange={(e) => setProbationEnds(e.target.value)} />
              </Field>
            )}
          </div>
        )}
        {me?.role === 'ADMIN' && role && role !== 'WORKER' && role !== 'ADMIN' && (
          <div className="flex items-start gap-2 sm:col-span-2">
            <Checkbox id="job-lead" checked={isLead} onCheckedChange={(c) => setIsLead(c === true)} />
            <div>
              <Label htmlFor="job-lead">Team leader / head</Label>
              <p className="text-muted-foreground text-xs">Sees the whole team’s work, not only their own.</p>
            </div>
          </div>
        )}
      </FormSection>

      <FormSection title="Time & attendance">
        <Field id="job-attendance" label="How attendance is tracked">
          <Select
            disabled={role === 'WORKER'}
            value={attendance}
            onValueChange={(v) => {
              setAttendanceTouched(true);
              setAttendance(v as AttendanceType);
            }}
          >
            <SelectTrigger id="job-attendance" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(ATTENDANCE_LABEL) as AttendanceType[]).map((a) => (
                <SelectItem key={a} value={a}>
                  {ATTENDANCE_LABEL[a]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          {attendance === 'GPS' ? (
            <p className="text-muted-foreground bg-secondary rounded-md p-3 text-xs">
              They check in and out from the app, and the place of each check-in is recorded. No machine is needed.
            </p>
          ) : (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm font-medium">Biometric machine</p>
              <BiometricMachine userId={user.id} />
              <p className="text-muted-foreground text-xs">
                Can be done later from their profile. Until their ID is on a machine, their punches cannot be matched to them.
              </p>
            </div>
          )}
        </div>
      </FormSection>

      <details className="group rounded-lg border">
        <summary className="hover:bg-muted/50 cursor-pointer list-none rounded-lg p-3 text-sm font-semibold">
          Rules for {user.name}{' '}
          <span className="text-muted-foreground font-normal">
            · weekly days off, shift and leave follow the company unless you change them here
          </span>
        </summary>
        <div className="p-3 pt-0">
          <PersonRules person={{ id: user.id, name: user.name, weeklyOff: user.weeklyOff ?? null }} />
        </div>
      </details>

      <StepFooter
        busy={busy}
        back={back}
        onSaveDraft={() =>
          void persist().then((ok) => {
            if (ok) toast.success('Draft saved');
          })
        }
      />
    </form>
  );
}
