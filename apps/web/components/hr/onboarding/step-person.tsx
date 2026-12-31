'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { INDIA_STATES } from '@vastu/contracts';
import type { AddressPartsDto, UpdateEmployeeProfileBodyDto, UserDto } from '@vastu/contracts';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { linkedMessage, useLinkBiometric } from '@/lib/api/hr-biometric';
import { ApiError } from '@/lib/api/client';
import { useUpdateEmployee } from '@/lib/api/hr';
import { useChangeDraftPhone, useCreateDraft } from '@/lib/api/hr-onboarding';
import { useEmployeeProfile } from '@/lib/api/hr-settings';
import { RemoveCustomerButton } from '@/components/customers/remove-customer-button';
import { useCustomer } from '@/lib/api/customers';
import { useAuth } from '@/lib/auth';
import { Field } from './field';
import { ErrorBanner, FormSection, StepFooter, useProfileSave } from './step-kit';

interface PhoneOwner {
  id: string;
  name: string;
  kind: 'DRAFT' | 'STAFF' | 'CUSTOMER';
}

function ownerOf(details: unknown): PhoneOwner | null {
  const o = (details as { owner?: PhoneOwner } | null)?.owner;
  return o && typeof o.id === 'string' ? o : null;
}

/** What to do about a taken number: open the draft, or (Admin) clear out a customer account nobody uses. */
function PhoneOwnerNote({ owner, onFree }: { owner: PhoneOwner; onFree: () => void }) {
  const { user: me } = useAuth();
  // The customer's own record says whether anything is attached to them (Admin and Office can open it).
  const customer = useCustomer(owner.id, owner.kind === 'CUSTOMER');
  const empty = customer.data ? !customer.data.valid : false;
  return (
    <div className="bg-muted/50 text-muted-foreground sm:col-span-2 space-y-2 rounded-md border p-3 text-sm">
      {owner.kind === 'DRAFT' && (
        <p>
          <Link className="text-primary underline" href={`/hr/employees/onboard?draft=${owner.id}&step=person`}>
            Open {owner.name}&apos;s onboarding
          </Link>{' '}
          instead of starting another, or use a different number.
        </p>
      )}
      {owner.kind === 'STAFF' && <p>That is an existing employee. Use a different number, or open their profile under Employees.</p>}
      {owner.kind === 'CUSTOMER' && (
        <>
          <p>
            {empty
              ? `${owner.name} is a customer account with no lead and no project, so nothing needs it.`
              : `${owner.name} is a customer.`}{' '}
            <Link className="text-primary underline" href={`/customers/${owner.id}`}>
              Open their page
            </Link>
            , or use a different number.
          </p>
          {empty && me?.role === 'ADMIN' && (
            <div className="flex items-center gap-2">
              <RemoveCustomerButton id={owner.id} name={owner.name} onRemoved={onFree} />
              <span className="text-xs">or use a different number above.</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const NO_ADDRESS: AddressPartsDto = { line1: '', city: '', state: '', pin: '', landmark: '' };

type Initial = Record<string, unknown> | null;

/** Step 1 (prototype 4.2.1): who they are and where they live. Saving the first time starts the draft. */
export function StepPerson({ user, onSaved }: { user: UserDto | null; onSaved: (userId: string) => void }) {
  const profile = useEmployeeProfile(user?.id ?? '');
  if (user && profile.isPending) return <p className="text-muted-foreground text-sm">Loading…</p>;
  return <PersonForm key={profile.data?.updatedAt ?? 'new'} user={user} initial={user ? ((profile.data as Initial) ?? null) : null} onSaved={onSaved} />;
}

function AddressFields({
  prefix,
  value,
  onChange,
  disabled,
  errors,
}: {
  prefix: string;
  value: AddressPartsDto;
  onChange: (a: AddressPartsDto) => void;
  disabled?: boolean;
  errors: Record<string, string>;
}) {
  const set = (k: keyof AddressPartsDto) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  const err = (k: string) => errors[`${prefix}Parts.${k}`] ?? errors[`${prefix}.${k}`];
  return (
    <>
      <div className="sm:col-span-2">
        <Field id={`${prefix}-line1`} label="Address line 1" error={err('line1')}>
          <Input id={`${prefix}-line1`} disabled={disabled} value={value.line1} onChange={set('line1')} />
        </Field>
      </div>
      <Field id={`${prefix}-city`} label="City" error={err('city')}>
        <Input id={`${prefix}-city`} disabled={disabled} value={value.city} onChange={set('city')} />
      </Field>
      <Field id={`${prefix}-state`} label="State" error={err('state')}>
        <Select
          disabled={disabled}
          value={value.state}
          onValueChange={(state) => onChange({ ...value, state: state === '__none' ? '' : state })}
        >
          <SelectTrigger id={`${prefix}-state`} className="w-full">
            <SelectValue placeholder="Choose a state" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {value.state && <SelectItem value="__none">No state</SelectItem>}
            {value.state && !INDIA_STATES.some((s) => s.name === value.state) && (
              <SelectItem value={value.state}>{value.state}</SelectItem>
            )}
            {INDIA_STATES.map(({ name }) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field id={`${prefix}-pin`} label="PIN code" error={err('pin')}>
        <Input id={`${prefix}-pin`} inputMode="numeric" maxLength={6} disabled={disabled} value={value.pin} onChange={set('pin')} />
      </Field>
      <Field id={`${prefix}-landmark`} label="Landmark" error={err('landmark')}>
        <Input id={`${prefix}-landmark`} disabled={disabled} value={value.landmark} onChange={set('landmark')} />
      </Field>
    </>
  );
}

function PersonForm({ user, initial, onSaved }: { user: UserDto | null; initial: Initial; onSaved: (userId: string) => void }) {
  const createDraft = useCreateDraft();
  // A draft's number can still be corrected; a real person's is their login and stays.
  const phoneLocked = !!user && user.onboarding !== 'DRAFT';
  const changePhone = useChangeDraftPhone(user?.id ?? '');
  const update = useUpdateEmployee(user?.id ?? '');
  const { save, busy: saving, errors, setErrors, banner, setBanner } = useProfileSave(user?.id ?? null);
  const text = (k: string) => String(initial?.[k] ?? '');
  // From a machine page ("Create employee"): the name comes filled in, and they are linked once made.
  const search = useSearchParams();
  const providerStaffId = search.get('link');
  const link = useLinkBiometric();
  const [name, setName] = useState(user?.name ?? search.get('name') ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [email, setEmail] = useState(text('email'));
  const [dob, setDob] = useState(text('dateOfBirth'));
  const [gender, setGender] = useState(text('gender'));
  const [alt, setAlt] = useState(text('alternateMobile'));
  const [guardian, setGuardian] = useState(text('emergencyName'));
  const [guardianMobile, setGuardianMobile] = useState(text('emergencyMobile'));
  const parts = (k: string): AddressPartsDto => {
    const v = initial?.[k] as AddressPartsDto | null | undefined;
    // An address saved as one line before the parts existed shows as line 1.
    if (v) return { ...NO_ADDRESS, ...v };
    const line = initial?.[k.replace('Parts', '')];
    return { ...NO_ADDRESS, line1: typeof line === 'string' ? line : '' };
  };
  const [present, setPresent] = useState<AddressPartsDto>(() => parts('presentAddressParts'));
  const [permanent, setPermanent] = useState<AddressPartsDto>(() => parts('permanentAddressParts'));
  const [same, setSame] = useState(initial ? initial['addressSame'] === true || (!initial['permanentAddress'] && !initial['permanentAddressParts']) : true);
  const busy = createDraft.isPending || update.isPending || saving;
  const [creating, setCreating] = useState(false);
  // Who holds the number, when it is taken (the API names them).
  const [owner, setOwner] = useState<PhoneOwner | null>(null);

  /** Saves everything on this step. Returns the draft's id, or null when it did not go through. */
  async function persist(): Promise<string | null> {
    setOwner(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next['name'] = 'Enter their name.';
    if (!phoneLocked && !/^\d{10}$/.test(phone.trim())) next['phone'] = 'Enter a 10-digit mobile number.';
    setErrors(next);
    if (Object.keys(next).length) return null;
    setCreating(true);
    try {
      let id = user?.id;
      if (!id) {
        id = (await createDraft.mutateAsync({ name: name.trim(), phone: phone.trim() })).id;
        if (providerStaffId)
          await link
            .mutateAsync({ userId: id, providerStaffId, deviceId: search.get('device') })
            .then((r) => toast.success(linkedMessage(r)))
            .catch(() => toast.error('Added, but not linked to the machine. Link them in the Job step.'));
      }
      else {
        if (!phoneLocked && phone.trim() !== user?.phone) await changePhone.mutateAsync(phone.trim());
        if (name.trim() !== user?.name) await update.mutateAsync({ name: name.trim() });
      }
      const blank = (a: AddressPartsDto) => !Object.values(a).some((v) => v.trim());
      const body: UpdateEmployeeProfileBodyDto = {
        email: email.trim() || null,
        dateOfBirth: dob || null,
        gender: (gender || null) as UpdateEmployeeProfileBodyDto['gender'],
        alternateMobile: alt.trim() || null,
        emergencyName: guardian.trim() || null,
        emergencyMobile: guardianMobile.trim() || null,
        presentAddressParts: blank(present) ? null : present,
        addressSame: same,
        permanentAddressParts: same ? (blank(present) ? null : present) : blank(permanent) ? null : permanent,
      };
      // By the id just made: a hook bound at render time would still hold the empty one.
      const ok = await save(body, id);
      return ok ? id : null;
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setOwner(ownerOf(err.details));
          setErrors({ phone: err.message });
        }
        else setErrors(err.fieldErrors);
        setBanner(Object.keys(err.fieldErrors).length || err.status === 409 ? 'Fix the marked fields.' : err.message);
      } else setBanner('Something went wrong. Please try again.');
      return null;
    } finally {
      setCreating(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const id = await persist();
    if (id) {
      toast.success('Saved');
      onSaved(id);
    }
  }
  async function draftOnly() {
    const id = await persist();
    if (id) {
      toast.success('Draft saved');
      if (!user) onSaved(id);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <ErrorBanner text={banner} />
      <FormSection title="Personal details">
        <Field id="ob-name" label="Full name *" error={errors['name']}>
          <Input id="ob-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field id="ob-phone" label="Mobile *" error={errors['phone']} hint={phoneLocked ? 'Admins can change this under Job & rules.' : user ? 'This is their login. Fix it here while they are a draft.' : undefined}>
          <Input id="ob-phone" inputMode="tel" placeholder="10 digits" value={phone} disabled={phoneLocked} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        {owner && <PhoneOwnerNote owner={owner} onFree={() => setOwner(null)} />}
        <Field id="ob-email" label="Email" error={errors['email']}>
          <Input id="ob-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="ob-dob" label="Date of birth" error={errors['dateOfBirth']}>
          <Input id="ob-dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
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
        <Field id="ob-alt" label="Alternate mobile" error={errors['alternateMobile']}>
          <Input id="ob-alt" inputMode="tel" placeholder="10 digits" value={alt} onChange={(e) => setAlt(e.target.value)} />
        </Field>
        <Field id="ob-guardian" label="Guardian name" error={errors['emergencyName']}>
          <Input id="ob-guardian" value={guardian} onChange={(e) => setGuardian(e.target.value)} />
        </Field>
        <Field id="ob-guardian-mobile" label="Guardian / emergency mobile" error={errors['emergencyMobile']}>
          <Input id="ob-guardian-mobile" inputMode="tel" placeholder="10 digits" value={guardianMobile} onChange={(e) => setGuardianMobile(e.target.value)} />
        </Field>
      </FormSection>

      <FormSection title="Present address">
        <AddressFields prefix="presentAddress" value={present} onChange={setPresent} errors={errors} />
      </FormSection>

      <FormSection title="Permanent address">
        <div className="flex items-center gap-2 sm:col-span-2">
          <Switch id="ob-same" checked={same} onCheckedChange={setSame} />
          <Label htmlFor="ob-same" className="font-normal">
            Same as present
          </Label>
        </div>
        <AddressFields prefix="permanentAddress" value={same ? present : permanent} onChange={setPermanent} disabled={same} errors={errors} />
      </FormSection>

      <StepFooter busy={busy || creating} onSaveDraft={() => void draftOnly()} />
    </form>
  );
}
