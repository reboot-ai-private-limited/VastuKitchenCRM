'use client';

import {
  DEFAULT_COUNTRY,
  LEAD_SOURCES,
  type LeadPriority,
  createLeadBodySchema,
  type CreateLeadBodyDto,
  type LeadProductOfInterest,
  type LeadSource,
} from '@vastu/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useCreateLead } from '@/lib/api/leads';
import { SOURCE_LABEL } from '@/lib/leads';
import { CountrySelect, dialFor } from './country-select';
import { PrioritySelect } from './priority';
import { FormSection, LEAD_DIALOG, LEAD_DIALOG_BODY, LEAD_DIALOG_FOOTER } from './form-layout';
import { ProductInterestPicker } from './product-interest-picker';

interface Form {
  name: string;
  phone: string;
  altPhone: string;
  email: string;
  city: string;
  notes: string;
  productsOfInterest: LeadProductOfInterest[];
  source: LeadSource | '';
  priority: LeadPriority | '';
  country: string;
  address: string;
  contactName: string;
}
const EMPTY: Form = {
  name: '',
  phone: '',
  altPhone: '',
  email: '',
  city: '',
  notes: '',
  productsOfInterest: [],
  source: '',
  priority: '',
  country: DEFAULT_COUNTRY,
  address: '',
  contactName: '',
};

export function AddLeadDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const create = useCreateLead();

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  function close(o: boolean) {
    if (create.isPending) return;
    if (!o) {
      setForm(EMPTY);
      setErrors({});
      setBanner(null);
      setDuplicateId(null);
    }
    onOpenChange(o);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setDuplicateId(null);
    // Empty optional fields are omitted, not sent as "".
    const { productsOfInterest, ...textFields } = form;
    const raw: Record<string, unknown> = Object.fromEntries(
      Object.entries(textFields).filter(([, v]) => v.trim() !== ''),
    );
    if (productsOfInterest.length > 0) raw['productsOfInterest'] = productsOfInterest;
    const parsed = createLeadBodySchema.safeParse(raw);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        next[String(issue.path[0] ?? '')] ||= friendly(String(issue.path[0]), issue.message);
      setErrors(next);
      return;
    }
    setErrors({});
    create.mutate(parsed.data as CreateLeadBodyDto, {
      onSuccess: (lead) => {
        toast.success(`${lead.name} added`);
        close(false);
      },
      onError: (err) => {
        if (err instanceof ApiError && err.status === 409) {
          setErrors({ phone: 'A lead with this phone number already exists.' });
          const id = (err.details as { existingLeadId?: string } | undefined)?.existingLeadId;
          if (id) setDuplicateId(id);
        } else if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
          setErrors(err.fieldErrors);
        } else
          setBanner(
            err instanceof ApiError ? err.message : 'Something went wrong. Please try again.',
          );
      },
    });
  }

  const field = (
    id: Exclude<keyof Form, 'productsOfInterest' | 'source' | 'priority' | 'country'>,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`lead-${id}`}>{label}</Label>
      <Input
        id={`lead-${id}`}
        value={form[id]}
        onChange={(e) => set(id, e.target.value as never)}
        aria-invalid={!!errors[id]}
        aria-describedby={errors[id] ? `lead-${id}-err` : undefined}
        {...props}
      />
      {errors[id] && (
        <p id={`lead-${id}-err`} className="text-danger text-xs">
          {errors[id]}{' '}
          {id === 'phone' && duplicateId && (
            <Link href={`/leads/${duplicateId}`} className="underline">
              Open lead
            </Link>
          )}
        </p>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className={LEAD_DIALOG}>
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
          <DialogHeader className="border-b p-4">
            <DialogTitle>Add lead</DialogTitle>
            <DialogDescription>One lead per phone number.</DialogDescription>
          </DialogHeader>
          <div className={LEAD_DIALOG_BODY}>
            {banner && (
              <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
                {banner}
              </p>
            )}
            <FormSection title="Contact">
              {field('name', 'Name *', { autoComplete: 'off', maxLength: 120 })}
              {field('contactName', 'Point of contact name', {
                autoComplete: 'off',
                maxLength: 120,
              })}
              <div className="space-y-1.5">
                <Label htmlFor="lead-phone">Phone *</Label>
                <PhoneInput
                  key={form.country}
                  defaultDial={dialFor(form.country)}
                  id="lead-phone"
                  value={form.phone}
                  onChange={(v) => set('phone', v)}
                  aria-invalid={!!errors.phone}
                  aria-describedby={errors.phone ? 'lead-phone-err' : undefined}
                />
                {errors.phone && (
                  <p id="lead-phone-err" className="text-danger text-xs">
                    {errors.phone}{' '}
                    {duplicateId && (
                      <Link href={`/leads/${duplicateId}`} className="underline">
                        Open lead
                      </Link>
                    )}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-altPhone">Alternate phone</Label>
                <PhoneInput
                  key={form.country}
                  defaultDial={dialFor(form.country)}
                  id="lead-altPhone"
                  value={form.altPhone}
                  onChange={(v) => set('altPhone', v)}
                  aria-invalid={!!errors.altPhone}
                  aria-describedby={errors.altPhone ? 'lead-altPhone-err' : undefined}
                />
                {errors.altPhone && (
                  <p id="lead-altPhone-err" className="text-danger text-xs">
                    {errors.altPhone}
                  </p>
                )}
              </div>
              {field('email', 'Email', { type: 'email', autoComplete: 'off' })}
            </FormSection>
            <FormSection title="Location">
              <div className="space-y-1.5">
                <Label htmlFor="lead-country">Country</Label>
                <CountrySelect
                  id="lead-country"
                  value={form.country}
                  onChange={(v) => set('country', v)}
                />
              </div>
              {field('city', 'City', { autoComplete: 'off', maxLength: 500 })}
              <div className="sm:col-span-2">
                {field('address', 'Address', { autoComplete: 'off', maxLength: 500 })}
              </div>
            </FormSection>
            <FormSection title="Lead details">
              <div className="space-y-1.5">
                <Label htmlFor="lead-source">Source *</Label>
                <Select value={form.source} onValueChange={(v) => set('source', v as LeadSource)}>
                  <SelectTrigger id="lead-source" className="w-full" aria-invalid={!!errors.source}>
                    <SelectValue placeholder="Where did this lead come from?" />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAD_SOURCES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {SOURCE_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.source && <p className="text-danger text-xs">{errors.source}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-priority">Priority</Label>
                <PrioritySelect
                  id="lead-priority"
                  value={form.priority || null}
                  onChange={(v) => set('priority', v ?? '')}
                />
              </div>
              <div className="sm:col-span-2">
                <div className="space-y-1.5">
                  <Label>Product of interest</Label>
                  <ProductInterestPicker
                    value={form.productsOfInterest}
                    onChange={(v) => set('productsOfInterest', v)}
                    disabled={create.isPending}
                  />
                </div>
              </div>
            </FormSection>
            <FormSection title="Notes">
              <div className="sm:col-span-2">
                <div className="space-y-1.5">
                  <Label htmlFor="lead-notes">Notes</Label>
                  <Textarea
                    id="lead-notes"
                    value={form.notes}
                    maxLength={2000}
                    onChange={(e) => set('notes', e.target.value)}
                  />
                  {errors.notes && <p className="text-danger text-xs">{errors.notes}</p>}
                </div>
              </div>
            </FormSection>
          </div>
          <DialogFooter className={LEAD_DIALOG_FOOTER}>
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={create.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Adding…' : 'Add lead'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function friendly(field: string, message: string): string {
  if (field === 'name') return 'Enter a name.';
  if (field === 'source') return 'Choose a source.';
  if (field === 'phone' || field === 'altPhone')
    return 'Enter a valid mobile number for the chosen country code.';
  if (field === 'email') return 'Enter a valid email address.';
  return message;
}
