'use client';

import {
  ATTENDANCE_TYPES,
  createUserBodySchema,
  type AttendanceType,
  type StaffRole,
  type UserDto,
} from '@vastu/contracts';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { Surface, SurfaceContent, SurfaceDescription, SurfaceFooter, SurfaceHeader, SurfaceTitle } from '@/components/hr/ui/surface';
import { ApiError } from '@/lib/api/client';
import { useCreateEmployee, useUpdateEmployee } from '@/lib/api/hr';
import { ATTENDANCE_LABEL, ROLE_LABEL, assignableRoles, parseRupees } from '@/lib/hr';
import { formatPhone } from '@/lib/leads';
import { useAuth } from '@/lib/auth';

interface Form {
  name: string;
  phone: string;
  role: StaffRole | '';
  isLead: boolean;
  attendanceType: AttendanceType | '';
  salary: string;
  employmentType: 'SALARIED' | 'CONTRACTUAL';
  payBasis: 'DAILY' | 'MONTHLY';
  dailyRate: string;
  weeklyOff: string;
  createLogin: boolean;
  password: string;
}

const blank = (): Form => ({
  name: '',
  phone: '',
  role: '',
  isLead: false,
  attendanceType: '',
  salary: '',
  employmentType: 'SALARIED',
  payBasis: 'DAILY',
  dailyRate: '',
  weeklyOff: '',
  createLogin: true,
  password: '',
});
const fromUser = (u: UserDto): Form => ({
  name: u.name,
  phone: u.phone,
  role: u.role === 'CUSTOMER' ? '' : u.role,
  isLead: u.isLead,
  attendanceType: u.attendanceType ?? '',
  salary: u.fixedSalary !== undefined ? String(u.fixedSalary) : '',
  employmentType: u.employmentType,
  payBasis: u.payBasis ?? 'DAILY',
  dailyRate: u.dailyRate ? String(u.dailyRate) : '',
  weeklyOff: u.weeklyOff ?? '',
  createLogin: false,
  password: '',
});

const FRIENDLY: Record<string, string> = {
  name: 'Enter a name.',
  phone: 'Enter a 10-digit mobile number.',
  role: 'Choose a role.',
  attendanceType: 'Choose how attendance is tracked.',
  fixedSalary: 'Enter the monthly salary in whole rupees.',
};

/**
 * Add or edit an employee. Role choices follow what the signed-in person may assign (HR cannot make Admin or HR
 * accounts). A login is optional: floor staff tracked only by biometric need none.
 */
export function EmployeeSheet({
  user,
  open,
  onOpenChange,
}: {
  user: UserDto | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { user: me } = useAuth();
  const editing = user !== null;
  const create = useCreateEmployee();
  const update = useUpdateEmployee(user?.id ?? '');
  const [form, setForm] = useState<Form>(() => (user ? fromUser(user) : blank()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const roles = assignableRoles(me?.role);

  function close(o: boolean) {
    if (pending) return;
    onOpenChange(o);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const salary = parseRupees(form.salary, { allowEmpty: true });
    if (!salary.ok) return setErrors({ fixedSalary: salary.error });
    const rate = parseRupees(form.dailyRate, { allowEmpty: true });
    if (!rate.ok) return setErrors({ dailyRate: rate.error });
    const onError = (err: unknown) => {
      if (err instanceof ApiError && err.status === 409)
        setErrors({ phone: 'An account with this phone number already exists.' });
      else if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0)
        setErrors(err.fieldErrors);
      else
        setBanner(
          err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
        );
    };
    if (editing) {
      const next: Record<string, unknown> = {};
      if (form.name.trim() !== user.name) next['name'] = form.name.trim();
      if (form.role && form.role !== user.role) next['role'] = form.role;
      if (form.isLead !== user.isLead || (form.role !== user.role && form.isLead)) next['isLead'] = form.isLead;
      if (form.attendanceType && form.attendanceType !== user.attendanceType)
        next['attendanceType'] = form.attendanceType;
      if (user.fixedSalary !== undefined && salary.value !== user.fixedSalary)
        next['fixedSalary'] = salary.value;
      if (form.employmentType !== user.employmentType) next['employmentType'] = form.employmentType;
      if (form.employmentType === 'CONTRACTUAL') {
        if (form.employmentType !== user.employmentType || form.payBasis !== user.payBasis) {
          next['payBasis'] = form.payBasis;
        }
      } else if (user.payBasis !== null) {
        next['payBasis'] = null;
      }
      if (user.dailyRate !== undefined && rate.value !== user.dailyRate)
        next['dailyRate'] = rate.value;
      if ((form.weeklyOff.trim() || null) !== user.weeklyOff)
        next['weeklyOff'] = form.weeklyOff.trim() || null;
      if (form.name.trim() === '') return setErrors({ name: FRIENDLY['name']! });
      if (Object.keys(next).length === 0) return onOpenChange(false);
      setErrors({});
      update.mutate(next, {
        onSuccess: () => {
          toast.success('Employee updated');
          onOpenChange(false);
        },
        onError,
      });
      return;
    }
    const parsed = createUserBodySchema.safeParse({
      name: form.name,
      phone: form.phone,
      role: form.role || undefined,
      isLead: form.isLead,
      attendanceType: form.attendanceType || undefined,
      fixedSalary: salary.value,
      employmentType: form.employmentType,
      payBasis: form.employmentType === 'CONTRACTUAL' ? form.payBasis : null,
      dailyRate: rate.value,
      weeklyOff: form.weeklyOff.trim() || null,
      ...(form.createLogin && form.password ? { password: form.password } : {}),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0] ?? '');
        next[k] ||= k === 'password' ? i.message : (FRIENDLY[k] ?? i.message);
      }
      return setErrors(next);
    }
    if (form.createLogin && !form.password)
      return setErrors({
        password: 'Set a password of at least 8 characters, or untick “Create a login”.',
      });
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (u) => {
        toast.success(`${u.name} added`);
        onOpenChange(false);
      },
      onError,
    });
  }

  const err = (k: string) => errors[k] && <p className="text-danger mt-1 text-xs">{errors[k]}</p>;

  return (
    <Surface open={open} onOpenChange={close}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
          <SurfaceHeader>
            <SurfaceTitle>{editing ? 'Edit employee' : 'Add employee'}</SurfaceTitle>
            <SurfaceDescription>
              {editing
                ? `${formatPhone(user.phone)} · Admins can change the mobile number under Job & rules.`
                : form.role === 'WORKER' ? 'HR manages workers without a CRM login.'
                : 'They can sign in with their phone number and password.'}
            </SurfaceDescription>
          </SurfaceHeader>
          <div className="flex-1 space-y-4 px-4">
            {banner && (
              <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
                {banner}
              </p>
            )}
            <div>
              <Label htmlFor="emp-name">Name *</Label>
              <Input
                id="emp-name"
                value={form.name}
                maxLength={120}
                autoComplete="off"
                aria-invalid={!!errors['name']}
                onChange={(e) => set('name', e.target.value)}
              />
              {err('name')}
            </div>
            {!editing && (
              <div>
                <Label htmlFor="emp-phone">Phone *</Label>
                <Input
                  id="emp-phone"
                  inputMode="tel"
                  placeholder="10-digit mobile"
                  autoComplete="off"
                  value={form.phone}
                  aria-invalid={!!errors['phone']}
                  onChange={(e) => set('phone', e.target.value)}
                />
                {err('phone')}
              </div>
            )}
            <div>
              <Label htmlFor="emp-role">CRM role *</Label>
              <Select disabled={me?.role !== 'ADMIN'} value={form.role} onValueChange={(v) => v === 'WORKER'
                ? setForm((f) => ({ ...f, role: 'WORKER', attendanceType: 'BIOMETRIC', isLead: false, createLogin: false, password: '', employmentType: 'CONTRACTUAL' }))
                : setForm((f) => ({ ...f, role: v as StaffRole, isLead: v === user?.role && user.isLead }))}>
                <SelectTrigger id="emp-role" className="w-full" aria-invalid={!!errors['role']}>
                  <SelectValue placeholder="Choose a role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {err('role')}
              {user && form.role !== user.role && (
                <p className="text-muted-foreground mt-1 text-xs">
                  Changing roles signs this employee out, clears personal permissions and removes
                  previous lead team assignments. Uploaded files and history stay on the lead.
                </p>
              )}
              {me?.role === 'HR' && (
                <p className="text-muted-foreground mt-1 text-xs">
                  Only an Admin can change the CRM role.
                </p>
              )}
              {me?.role === 'ADMIN' && form.role && form.role !== 'WORKER' && (form.role !== 'ADMIN' || me?.isLead) && (
                <div className="mt-3 flex items-start gap-2">
                  <Checkbox
                    id="emp-lead"
                    checked={form.isLead}
                    onCheckedChange={(c) => set('isLead', c === true)}
                  />
                  <div>
                    <Label htmlFor="emp-lead">
                      {form.role === 'ADMIN' ? 'Super admin' : 'Team leader / head'}
                    </Label>
                    <p className="text-muted-foreground text-xs">
                      {form.role === 'ADMIN'
                        ? 'Can add, edit and remove other Admins.'
                        : 'Sees the whole team’s work, not only their own.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="emp-att">Attendance *</Label>
              <Select
                disabled={form.role === 'WORKER'}
                value={form.attendanceType}
                onValueChange={(v) => set('attendanceType', v as AttendanceType)}
              >
                <SelectTrigger
                  id="emp-att"
                  className="w-full"
                  aria-invalid={!!errors['attendanceType']}
                >
                  <SelectValue placeholder="How is attendance tracked?" />
                </SelectTrigger>
                <SelectContent>
                  {ATTENDANCE_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {ATTENDANCE_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {err('attendanceType')}
              <p className="text-muted-foreground mt-1 text-xs">
                GPS: checks in from the phone app. Biometric: punches are entered by HR (simulated
                for now).
              </p>
            </div>
            {(!editing || user.fixedSalary !== undefined) && (
              <div className="space-y-3 rounded-lg border p-3">
                {form.role !== 'WORKER' && <div>
                  <p className="mb-1.5 text-sm font-medium">Employment</p>
                  <Segmented
                    label="Employment"
                    value={form.employmentType}
                    options={[
                      ['SALARIED', 'Salaried'],
                      ['CONTRACTUAL', 'Contractual'],
                    ]}
                    onChange={(v) => set('employmentType', v)}
                  />
                </div>}
                {form.employmentType === 'CONTRACTUAL' && (
                  <div>
                    <p className="mb-1.5 text-sm font-medium">Paid</p>
                    <Segmented
                      label="Pay basis"
                      value={form.payBasis}
                      options={[
                        ['DAILY', 'By the day'],
                        ['MONTHLY', 'Fixed per month'],
                      ]}
                      onChange={(v) => set('payBasis', v)}
                    />
                  </div>
                )}
                {form.employmentType === 'CONTRACTUAL' && form.payBasis === 'DAILY' ? (
                  <div>
                    <Label htmlFor="emp-rate">Daily rate (₹ per day present)</Label>
                    <Input
                      id="emp-rate"
                      inputMode="numeric"
                      placeholder="0"
                      value={form.dailyRate}
                      aria-invalid={!!errors['dailyRate']}
                      onChange={(e) => set('dailyRate', e.target.value)}
                    />
                    {err('dailyRate')}
                  </div>
                ) : (
                  <div>
                    <Label htmlFor="emp-salary">
                      {form.employmentType === 'CONTRACTUAL'
                        ? 'Fixed amount per month (₹, whatever the attendance)'
                        : 'Monthly salary (₹, prorated by days present)'}
                    </Label>
                    <Input
                      id="emp-salary"
                      inputMode="numeric"
                      placeholder="0"
                      value={form.salary}
                      aria-invalid={!!errors['fixedSalary']}
                      onChange={(e) => set('salary', e.target.value)}
                    />
                    {err('fixedSalary')}
                  </div>
                )}
              </div>
            )}
            <div>
              <Label htmlFor="emp-off">Weekly off (optional)</Label>
              <Input
                id="emp-off"
                placeholder="Leave empty for the role / company rule"
                value={form.weeklyOff}
                aria-invalid={!!errors['weeklyOff']}
                onChange={(e) => set('weeklyOff', e.target.value)}
              />
              {err('weeklyOff')}
              <p className="text-muted-foreground mt-1 text-xs">
                Only if this person’s day off differs. Examples: SUN, MON, SAT:1,3 (1st and 3rd
                Saturday), SUN; SAT:2,4.
              </p>
            </div>
            {!editing && form.role !== 'WORKER' && (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="emp-login"
                    checked={form.createLogin}
                    onCheckedChange={(c) => set('createLogin', c === true)}
                  />
                  <Label htmlFor="emp-login">Create a login</Label>
                </div>
                {form.createLogin ? (
                  <div>
                    <Label htmlFor="emp-pass">Password</Label>
                    <Input
                      id="emp-pass"
                      type="password"
                      autoComplete="new-password"
                      value={form.password}
                      aria-invalid={!!errors['password']}
                      onChange={(e) => set('password', e.target.value)}
                    />
                    {err('password')}
                    <p className="text-muted-foreground mt-1 text-xs">
                      At least 8 characters. Share it with them yourself; it can be reset later.
                    </p>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    No login: for floor staff tracked only by biometric. You can give them one later
                    with “Create login”.
                  </p>
                )}
              </div>
            )}
          </div>
          <SurfaceFooter className="flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : editing ? 'Save changes' : 'Add employee'}
            </Button>
          </SurfaceFooter>
        </form>
      </SurfaceContent>
    </Surface>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="bg-secondary inline-flex rounded-lg p-0.5 text-sm"
    >
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={
            value === v
              ? 'bg-card shadow-card rounded-md px-3 py-1 font-medium'
              : 'text-muted-foreground hover:text-foreground rounded-md px-3 py-1 font-medium'
          }
        >
          {text}
        </button>
      ))}
    </div>
  );
}
