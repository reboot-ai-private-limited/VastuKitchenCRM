'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type {
  AttendanceType,
  EmploymentType,
  StaffRole,
  UpdateEmployeeProfileBodyDto,
  UserDto,
} from '@vastu/contracts';
import { StatePicker } from '@/components/common/state-picker';
import { Button } from '@/components/ui/button';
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
import { useDesignationList, useStaffOptions, useUpdateDesignation, useUpdateEmployee } from '@/lib/api/hr';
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
import { useEmployeeBiometric, useLocations, useSetEmployeeBiometric } from '@/lib/api/hr-biometric';
import { Field, type StepProps } from './field';
import { PolicyPreset } from './policy-preset';
import { ErrorBanner, FormSection, StepFooter } from './step-kit';

/** Step 3 (prototype 4.2.3): job details, how attendance is tracked, and the rules they start with. */
export function StepJob({ user, ...nav }: StepProps & { user: UserDto }) {
  const profile = useEmployeeProfile(user.id);
  if (profile.isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;
  return <JobForm user={user} initial={profile.data ?? null} {...nav} />;
}

function JobForm({
  user,
  initial,
  next,
  back,
}: StepProps & { user: UserDto; initial: Record<string, unknown> | null }) {
  const { user: me } = useAuth();
  const designations = useDesignationList(false);
  const update = useUpdateEmployee(user.id);
  const saveProfile = useSaveEmployeeProfile(user.id);
  const roles = assignableRoles(me?.role);
  const [designation, setDesignation] = useState(user.designation ?? '');
  const [changingAccess, setChangingAccess] = useState(false);
  const [remember, setRemember] = useState(true);
  const updateDesignation = useUpdateDesignation();
  // The placeholder role of a fresh draft is not a choice: make HR pick one.
  const [role, setRole] = useState<StaffRole | ''>(
    user.designation ? (user.role as StaffRole) : '',
  );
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
  const [probationEnds, setProbationEnds] = useState(
    (initial?.['probationEndsOn'] as string | null) ?? '',
  );
  const [workState, setWorkState] = useState((initial?.['workState'] as string | null) ?? '');
  // null = not touched: the box shows the suggested next code until the person types.
  const [typedCode, setCode] = useState<string | null>(
    (initial?.['employeeCode'] as string | null) ?? null,
  );
  const suggestion = useNextEmployeeCode(typedCode === null);
  const code = typedCode ?? suggestion.data?.code ?? '';
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const staffList = useStaffOptions();
  const departments = useDepartments();
  const [departmentId, setDepartmentId] = useState((initial?.['departmentId'] as string | null) ?? '');
  const [managerId, setManagerId] = useState((initial?.['reportingManagerId'] as string | null) ?? '');
  const busy = update.isPending || saveProfile.isPending;
  const entry = (designations.data ?? []).find((d) => d.name === designation) ?? null;
  const fromDesignation = !!role && entry?.role === role;

  function chooseDesignation(name: string) {
    setDesignation(name);
    const d = (designations.data ?? []).find((x) => x.name === name);
    // Its access fills in; with none set, HR picks one here (and can keep it for the designation).
    if (d?.role && roles.includes(d.role)) {
      setRole(d.role);
      setChangingAccess(false);
    } else {
      setRole('');
      setChangingAccess(true);
    }
  }

  async function persist(): Promise<boolean> {
    setBanner(null);
    const problems: Record<string, string> = {};
    if (!designation) problems['designation'] = 'Choose a designation.';
    if (!role) problems['role'] = 'Choose their app access.';
    if (!joining) problems['joiningDate'] = 'Add the joining date.';
    setErrors(problems);
    if (Object.keys(problems).length) return false;
    try {
      // A designation with no access yet learns it from this first choice.
      if (entry && !entry.role && remember && role)
        await updateDesignation.mutateAsync({ id: entry.id, role });
      await update.mutateAsync({
        designation,
        role: role as StaffRole,
        isLead,
        employmentType: employment,
        attendanceType: attendance,
      });
      const body: Record<string, unknown> = {
        joiningDate: joining,
        probationEndsOn: employment === 'SALARIED' ? probationEnds || null : null,
        contractEndsOn: employment === 'CONTRACTUAL' ? contractEnds || null : null,
        workState: workState.trim() || null,
        employeeCode: code.trim() || null,
        reportingManagerId: managerId || null,
        departmentId: departmentId || null,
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

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong.');
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <ErrorBanner text={banner} />
      <FormSection title="Job details">
        <Field id="job-employment" label="Employment type">
          <Select value={employment} onValueChange={(v) => setEmployment(v as EmploymentType)}>
            <SelectTrigger id="job-employment" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="SALARIED">Salaried: monthly CTC, leave, probation, statutory deductions</SelectItem>
              <SelectItem value="CONTRACTUAL">Contractual: by the day or a flat monthly amount</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field id="job-department" label="Department">
          <Select value={departmentId || 'none'} onValueChange={(v) => setDepartmentId(v === 'none' ? '' : v)}>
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
        <Field id="job-designation" label="Designation *" error={errors['designation']} hint="Its rules are the preset below.">
          <Select value={designation} onValueChange={chooseDesignation}>
            <SelectTrigger id="job-designation" className="w-full">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {(designations.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.name}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="space-y-1">
          <p className="text-xs font-medium">Works as (app access)</p>
          {role && !changingAccess ? (
            <p className="flex h-9 items-center gap-2 text-sm">
              <span className="font-medium">{ROLE_LABEL[role]}</span>
              <span className="text-muted-foreground text-xs">{fromDesignation ? 'from the designation' : 'set for this person'}</span>
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setChangingAccess(true)}>
                Special access
              </Button>
            </p>
          ) : (
            <>
              <Select value={role} onValueChange={(v) => setRole(v as StaffRole)}>
                <SelectTrigger id="job-role" className="w-full" aria-label="App access" aria-invalid={!!errors['role']}>
                  <SelectValue placeholder={designation ? 'Choose access' : 'Choose a designation first'} />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors['role'] && <p className="text-danger text-xs">{errors['role']}</p>}
              {entry && !entry.role && role && (
                <div className="flex items-center gap-2">
                  <Checkbox id="job-remember" checked={remember} onCheckedChange={(c) => setRemember(c === true)} />
                  <Label htmlFor="job-remember" className="text-xs font-normal">
                    Use this for everyone given “{entry.name}”
                  </Label>
                </div>
              )}
            </>
          )}
        </div>
        <Field id="job-manager" label="Reporting manager">
          <Select value={managerId || 'none'} onValueChange={(v) => setManagerId(v === 'none' ? '' : v)}>
            <SelectTrigger id="job-manager" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No one</SelectItem>
              {(staffList.data?.items ?? [])
                .filter((u) => u.id !== user.id)
                .map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name}
                    {u.designation ? ` · ${u.designation}` : ''}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="job-joining" label="Joining date *" error={errors['joiningDate']}>
          <Input id="job-joining" type="date" value={joining} onChange={(e) => setJoining(e.target.value)} />
        </Field>
        <Field id="job-code" label="Employee code" error={errors['employeeCode']} hint="The next free code. Change it if you like.">
          <Input id="job-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <Field id="job-location" label="Location" hint="Where they work. Machines for biometric follow it.">
          <Select value={locationId || 'none'} onValueChange={(v) => setBio.mutate({ locationId: v === 'none' ? null : v }, { onError: fail })}>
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
        <Field id="job-state" label="Work state" error={errors['workState']} hint="Professional tax follows it.">
          <StatePicker id="job-state" value={workState} onChange={setWorkState} clearable />
        </Field>
        {employment === 'CONTRACTUAL' ? (
          <Field id="job-contract-end" label="Contract end" error={errors['contractEndsOn']}>
            <Input id="job-contract-end" type="date" value={contractEnds} onChange={(e) => setContractEnds(e.target.value)} />
          </Field>
        ) : (
          <Field id="job-probation" label="Probation ends on" hint="Left empty, it is worked out from the company probation rule.">
            <Input id="job-probation" type="date" value={probationEnds} onChange={(e) => setProbationEnds(e.target.value)} />
          </Field>
        )}
        {role && role !== 'ADMIN' && (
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
          <Select value={attendance} onValueChange={(v) => setAttendance(v as AttendanceType)}>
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

      <FormSection title="Policy preset" cols={1}>
        <PolicyPreset userId={user.id} designation={designation} />
      </FormSection>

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
