'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { UpdateEmployeeProfileBodyDto, UserDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useUpdateEmployee } from '@/lib/api/hr';
import { useCreateDraft, useRefreshOnboarding } from '@/lib/api/hr-onboarding';
import { api } from '@/lib/api/client';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { Field } from './field';

const FIELDS = [
  'dateOfBirth',
  'pan',
  'uan',
  'esiNumber',
  'bankAccountName',
  'bankAccountNumber',
  'bankIfsc',
] as const;
type F = (typeof FIELDS)[number];

/** Step 1: who they are. Saving the first time starts the draft. */
export function StepPerson({
  user,
  onSaved,
}: {
  user: UserDto | null;
  onSaved: (userId: string) => void;
}) {
  if (!user) return <PersonForm user={null} initial={null} onSaved={onSaved} />;
  return <PersonWithProfile user={user} onSaved={onSaved} />;
}

function PersonWithProfile({
  user,
  onSaved,
}: {
  user: UserDto;
  onSaved: (userId: string) => void;
}) {
  const profile = useEmployeeProfile(user.id);
  if (profile.isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;
  return (
    <PersonForm
      key={profile.data?.updatedAt ?? 'new'}
      user={user}
      initial={profile.data ?? null}
      onSaved={onSaved}
    />
  );
}

function PersonForm({
  user,
  initial,
  onSaved,
}: {
  user: UserDto | null;
  initial: Record<string, unknown> | null;
  onSaved: (userId: string) => void;
}) {
  const createDraft = useCreateDraft();
  const update = useUpdateEmployee(user?.id ?? '');
  const refresh = useRefreshOnboarding();
  const [savingProfile, setSavingProfile] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [gender, setGender] = useState<string>((initial?.['gender'] as string | null) ?? '');
  const [rest, setRest] = useState<Record<F, string>>(
    () =>
      Object.fromEntries(FIELDS.map((f) => [f, (initial?.[f] as string | null) ?? ''])) as Record<
        F,
        string
      >,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const busy = createDraft.isPending || update.isPending || savingProfile;
  const upper: F[] = ['pan', 'bankIfsc'];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next['name'] = 'Enter their name.';
    if (!user && !/^\d{10}$/.test(phone.trim())) next['phone'] = 'Enter a 10-digit mobile number.';
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      let id = user?.id;
      if (!id) id = (await createDraft.mutateAsync({ name: name.trim(), phone: phone.trim() })).id;
      else if (name.trim() !== user?.name) await update.mutateAsync({ name: name.trim() });
      const body: Record<string, unknown> = { gender: gender || null };
      for (const f of FIELDS) body[f] = rest[f].trim() || null;
      // By the id just made: a hook bound at render time would still hold the empty one.
      setSavingProfile(true);
      try {
        await api(`/hr/employees/${id}/profile`, {
          method: 'PUT',
          body: body as UpdateEmployeeProfileBodyDto,
        });
      } finally {
        setSavingProfile(false);
      }
      await refresh();
      toast.success('Saved');
      onSaved(id);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409)
          setErrors({ phone: 'Someone already has this phone number (they may be a draft).' });
        else setErrors(err.fieldErrors);
        setBanner(
          Object.keys(err.fieldErrors).length || err.status === 409
            ? 'Fix the marked fields.'
            : err.message,
        );
      } else setBanner('Something went wrong. Please try again.');
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {banner && (
        <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
          {banner}
        </p>
      )}
      <fieldset className="grid gap-3 sm:grid-cols-4">
        <legend className="mb-1 text-sm font-semibold sm:col-span-4">About them</legend>
        <div className="sm:col-span-2">
          <Field id="ob-name" label="Full name *" error={errors['name']}>
            <Input id="ob-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
        </div>
        <Field
          id="ob-phone"
          label="Mobile *"
          error={errors['phone']}
          hint={user ? 'Cannot be changed.' : undefined}
        >
          <Input
            id="ob-phone"
            inputMode="tel"
            placeholder="10 digits"
            value={phone}
            disabled={!!user}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Field id="ob-gender" label="Gender">
          <Select value={gender || 'none'} onValueChange={(v) => setGender(v === 'none' ? '' : v)}>
            <SelectTrigger id="ob-gender" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not said</SelectItem>
              <SelectItem value="FEMALE">Female</SelectItem>
              <SelectItem value="MALE">Male</SelectItem>
              <SelectItem value="OTHER">Other</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </fieldset>

      <fieldset className="grid gap-3 border-t pt-4 sm:grid-cols-4">
        <legend className="mb-1 text-sm font-semibold sm:col-span-4">
          Date of birth and statutory numbers{' '}
          <span className="text-muted-foreground font-normal">
            · optional; EPF, ESI and tax use them
          </span>
        </legend>
        <Field id="ob-dob" label="Date of birth" error={errors['dateOfBirth']}>
          <Input
            id="ob-dob"
            type="date"
            value={rest.dateOfBirth}
            onChange={(e) => setRest((r) => ({ ...r, dateOfBirth: e.target.value }))}
          />
        </Field>
        {(
          [
            ['pan', 'PAN', 'ABCDE1234F'],
            ['uan', 'UAN (EPF)', '12 digits'],
            ['esiNumber', 'ESI number', '10 or 17 digits'],
          ] as const
        ).map(([k, label, ph]) => (
          <Field key={k} id={`ob-${k}`} label={label} error={errors[k]}>
            <Input
              id={`ob-${k}`}
              placeholder={ph}
              className={upper.includes(k) ? 'uppercase' : undefined}
              value={rest[k]}
              onChange={(e) =>
                setRest((r) => ({
                  ...r,
                  [k]: upper.includes(k) ? e.target.value.toUpperCase() : e.target.value,
                }))
              }
            />
          </Field>
        ))}
      </fieldset>

      <fieldset className="grid gap-3 border-t pt-4 sm:grid-cols-3">
        <legend className="mb-1 text-sm font-semibold sm:col-span-3">
          Bank account{' '}
          <span className="text-muted-foreground font-normal">· optional; for paying salary</span>
        </legend>
        {(
          [
            ['bankAccountName', 'Name on the account', ''],
            ['bankAccountNumber', 'Account number', ''],
            ['bankIfsc', 'IFSC', 'HDFC0001234'],
          ] as const
        ).map(([k, label, ph]) => (
          <Field key={k} id={`ob-${k}`} label={label} error={errors[k]}>
            <Input
              id={`ob-${k}`}
              placeholder={ph}
              className={upper.includes(k) ? 'uppercase' : undefined}
              value={rest[k]}
              onChange={(e) =>
                setRest((r) => ({
                  ...r,
                  [k]: upper.includes(k) ? e.target.value.toUpperCase() : e.target.value,
                }))
              }
            />
          </Field>
        ))}
      </fieldset>

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save and continue'}
        </Button>
      </div>
    </form>
  );
}
