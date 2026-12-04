'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { EmployeeProfileDto, UpdateEmployeeProfileBodyDto, UserDto } from '@vastu/contracts';
import { BiometricCard } from '@/components/hr/biometric/biometric-card';
import { StatePicker } from '@/components/common/state-picker';
import { Button } from '@/components/ui/button';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import {
  useEmployeeProfile,
  useNextEmployeeCode,
  useSaveEmployeeProfile,
} from '@/lib/api/hr-settings';
import { formatDate } from '@/lib/format';

type Field = Exclude<keyof UpdateEmployeeProfileBodyDto, 'status' | 'gender'>;

const FIELDS: Array<{
  key: Field;
  label: string;
  type?: 'date';
  placeholder?: string;
  upper?: boolean;
  hint?: string;
}> = [
  { key: 'employeeCode', label: 'Employee code', placeholder: 'VK-001' },
  {
    key: 'joiningDate',
    label: 'Joining date',
    type: 'date',
    hint: 'Probation end fills in from HR settings when left empty.',
  },
  { key: 'probationEndsOn', label: 'Probation ends on', type: 'date' },
  { key: 'confirmedOn', label: 'Confirmed on', type: 'date' },
  { key: 'contractEndsOn', label: 'Contract ends on', type: 'date' },
  { key: 'workState', label: 'Work state (for professional tax)', placeholder: 'WB', upper: true },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date' },
  { key: 'pan', label: 'PAN', placeholder: 'ABCDE1234F', upper: true },
  { key: 'uan', label: 'UAN (EPF)', placeholder: '12 digits' },
  { key: 'esiNumber', label: 'ESI number', placeholder: '10 or 17 digits' },
  { key: 'bankAccountName', label: 'Bank account name' },
  { key: 'bankAccountNumber', label: 'Bank account number' },
  { key: 'bankIfsc', label: 'IFSC', placeholder: 'HDFC0001234', upper: true },
];

const SECTIONS: Array<{ title: string; keys: Field[] }> = [
  {
    title: 'Employment',
    keys: [
      'employeeCode',
      'joiningDate',
      'probationEndsOn',
      'confirmedOn',
      'contractEndsOn',
      'workState',
    ],
  },
  { title: 'Statutory', keys: ['dateOfBirth', 'pan', 'uan', 'esiNumber'] },
  { title: 'Bank', keys: ['bankAccountName', 'bankAccountNumber', 'bankIfsc'] },
];

type Form = Record<Field, string> & { gender: string; status: EmployeeProfileDto['status'] };

const toForm = (p: EmployeeProfileDto): Form => ({
  ...(Object.fromEntries(FIELDS.map((f) => [f.key, p[f.key] ?? ''])) as Record<Field, string>),
  gender: p.gender ?? '',
  status: p.status,
});

/** Only what changed; an emptied box clears the field. */
export function profileChanges(
  before: EmployeeProfileDto,
  form: Form,
): UpdateEmployeeProfileBodyDto {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const v = form[f.key].trim();
    const next = v === '' ? null : v;
    if (next !== (before[f.key] ?? null)) out[f.key] = next;
  }
  const gender = form.gender === '' ? null : form.gender;
  if (gender !== before.gender) out.gender = gender;
  if (form.status !== before.status) out.status = form.status;
  return out as UpdateEmployeeProfileBodyDto;
}

export function EmployeeHrProfileSheet({ user, onClose }: { user: UserDto; onClose: () => void }) {
  const q = useEmployeeProfile(user.id);
  return (
    <Surface open onOpenChange={(o) => !o && onClose()}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-md">
        {q.data ? (
          <ProfileForm
            key={q.data.updatedAt ?? 'new'}
            user={user}
            profile={q.data}
            onClose={onClose}
          />
        ) : (
          <div className="space-y-3 p-4" aria-busy>
            <SurfaceHeader>
              <SurfaceTitle>HR profile</SurfaceTitle>
              <SurfaceDescription>{user.name}</SurfaceDescription>
            </SurfaceHeader>
            {q.isError ? (
              <p className="text-danger text-sm">
                {q.error instanceof ApiError ? q.error.message : 'Couldn’t load the profile.'}
              </p>
            ) : (
              <>
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </>
            )}
          </div>
        )}
      </SurfaceContent>
    </Surface>
  );
}

function ProfileForm({
  user,
  profile,
  onClose,
}: {
  user: UserDto;
  profile: EmployeeProfileDto;
  onClose: () => void;
}) {
  const save = useSaveEmployeeProfile(user.id);
  const nextCode = useNextEmployeeCode(!profile.employeeCode);
  const [form, setForm] = useState<Form>(() => toForm(profile));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const changes = profileChanges(profile, form);
  const dirty = Object.keys(changes).length > 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) return onClose();
    setBanner(null);
    save.mutate(changes, {
      onSuccess: () => {
        toast.success('HR profile saved');
        onClose();
      },
      onError: (err) => {
        if (err instanceof ApiError) {
          setErrors(err.fieldErrors);
          setBanner(
            Object.keys(err.fieldErrors).length
              ? 'Nothing was saved. Fix the marked fields.'
              : err.message,
          );
        } else setBanner('Something went wrong. Please try again.');
      },
    });
  }

  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => {
      const c = { ...e };
      delete c[k];
      return c;
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
      <SurfaceHeader>
        <SurfaceTitle>HR profile</SurfaceTitle>
        <SurfaceDescription>
          {user.name} · {profile.employmentType === 'CONTRACTUAL' ? 'Contractual' : 'Salaried'}
          {profile.updatedAt &&
            ` · last changed ${formatDate(profile.updatedAt)}${profile.updatedByName ? ` by ${profile.updatedByName}` : ''}`}
        </SurfaceDescription>
      </SurfaceHeader>
      <div className="flex-1 space-y-5 px-4">
        {banner && (
          <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
            {banner}
          </p>
        )}
        <BiometricCard userId={user.id} />
        {SECTIONS.map((s) => (
          <fieldset key={s.title} className="space-y-3">
            <legend className="text-sm font-semibold">{s.title}</legend>
            {s.keys.map((k) => {
              const f = FIELDS.find((x) => x.key === k)!;
              return (
                <div key={k}>
                  <Label htmlFor={`hrp-${k}`}>{f.label}</Label>
                  {k === 'workState' ? (
                    <StatePicker
                      id="hrp-workState"
                      value={form[k]}
                      onChange={(c) => set(k, c)}
                      clearable
                    />
                  ) : (
                    <Input
                      id={`hrp-${k}`}
                      type={f.type ?? 'text'}
                      placeholder={
                        k === 'employeeCode' && nextCode.data
                          ? `Next: ${nextCode.data.code}`
                          : f.placeholder
                      }
                      value={form[k]}
                      aria-invalid={!!errors[k]}
                      className={f.upper ? 'uppercase' : undefined}
                      onChange={(e) =>
                        set(k, f.upper ? e.target.value.toUpperCase() : e.target.value)
                      }
                    />
                  )}
                  {errors[k] ? (
                    <p className="text-danger mt-1 text-xs">{errors[k]}</p>
                  ) : (
                    f.hint && <p className="text-muted-foreground mt-1 text-xs">{f.hint}</p>
                  )}
                </div>
              );
            })}
            {s.title === 'Statutory' && (
              <div>
                <Label htmlFor="hrp-gender">Gender</Label>
                <Select
                  value={form.gender || 'NONE'}
                  onValueChange={(v) => set('gender', v === 'NONE' ? '' : v)}
                >
                  <SelectTrigger id="hrp-gender">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Not given</SelectItem>
                    <SelectItem value="FEMALE">Female</SelectItem>
                    <SelectItem value="MALE">Male</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </fieldset>
        ))}
      </div>
      <SurfaceFooter className="flex-row justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : dirty ? 'Save changes' : 'Done'}
        </Button>
      </SurfaceFooter>
    </form>
  );
}
