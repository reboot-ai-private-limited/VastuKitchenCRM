'use client';

import {
  LEAD_SOURCES,
  MAX_OTHER_PHONES,
  updateLeadBodySchema,
  type LeadDto,
  type LeadPriority,
  type LeadProductOfInterest,
  type LeadSource,
  type UpdateLeadBodyDto,
} from '@vastu/contracts';
import { Plus, X } from 'lucide-react';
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
import { useUpdateLead } from '@/lib/api/leads';
import { SOURCE_LABEL } from '@/lib/leads';
import { CountrySelect, dialFor } from './country-select';
import { PrioritySelect } from './priority';
import { FormSection, LEAD_DIALOG, LEAD_DIALOG_BODY, LEAD_DIALOG_FOOTER } from './form-layout';
import { ProductInterestPicker } from './product-interest-picker';

interface Form {
  name: string;
  phone: string;
  altPhone: string;
  otherPhones: { label: string; phone: string }[];
  email: string;
  city: string;
  notes: string;
  productsOfInterest: LeadProductOfInterest[];
  source: LeadSource;
  priority: LeadPriority | null;
  country: string;
  address: string;
  contactName: string;
}

const toForm = (l: LeadDto): Form => ({
  name: l.name,
  phone: l.phone,
  altPhone: l.altPhone ?? '',
  otherPhones: (l.otherPhones ?? []).map((p) => ({ ...p })),
  email: l.email ?? '',
  city: l.city ?? '',
  notes: l.notes ?? '',
  productsOfInterest: l.productsOfInterest ?? [],
  source: l.source,
  priority: l.priority,
  country: l.country,
  address: l.address ?? '',
  contactName: l.contactName ?? '',
});

/** Only what changed is sent; an emptied optional field is sent as `null` so it is cleared, not left alone. */
export function diffLead(before: LeadDto, form: Form): UpdateLeadBodyDto {
  const was = toForm(before);
  const out: Record<string, unknown> = {};
  for (const k of ['name', 'phone', 'source'] as const)
    if (form[k].trim() !== was[k]) out[k] = form[k].trim();
  for (const k of ['altPhone', 'email', 'city', 'notes', 'address', 'contactName'] as const)
    if (form[k].trim() !== was[k]) out[k] = form[k].trim() === '' ? null : form[k].trim();
  // A row left completely empty is not a number.
  const others = form.otherPhones
    .map((p) => ({ label: p.label.trim(), phone: p.phone.trim() }))
    .filter((p) => p.label || p.phone);
  if (JSON.stringify(others) !== JSON.stringify(was.otherPhones)) out['otherPhones'] = others;
  if (form.priority !== was.priority) out['priority'] = form.priority;
  if (form.country !== was.country) out['country'] = form.country;
  const prevProducts = [...was.productsOfInterest].sort().join(',');
  const nextProducts = [...form.productsOfInterest].sort().join(',');
  if (prevProducts !== nextProducts) out['productsOfInterest'] = form.productsOfInterest;
  return out as UpdateLeadBodyDto;
}

const FRIENDLY: Record<string, string> = {
  name: 'Enter a name.',
  phone: 'Enter a valid mobile number for the chosen country code.',
  altPhone: 'Enter a valid mobile number for the chosen country code.',
  email: 'Enter a valid email address.',
  otherPhones: 'Give every other number a name and a valid mobile number.',
};

export function EditLeadDialog({ lead, onClose }: { lead: LeadDto; onClose: () => void }) {
  const [form, setForm] = useState<Form>(() => toForm(lead));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const update = useUpdateLead(lead.id);
  const body = diffLead(lead, form);
  const changed = Object.keys(body).length > 0;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  function save() {
    setBanner(null);
    const parsed = updateLeadBodySchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues)
        next[String(i.path[0] ?? '')] ||= FRIENDLY[String(i.path[0])] ?? i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    update.mutate(parsed.data, {
      onSuccess: () => {
        toast.success('Lead updated');
        onClose();
      },
      onError: (e) => {
        if (e instanceof ApiError && e.status === 409)
          setBanner('Another lead already uses one of these numbers.');
        else if (e instanceof ApiError && Object.keys(e.fieldErrors).length > 0)
          setErrors(e.fieldErrors);
        else
          setBanner(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      },
    });
  }

  const setOther = (i: number, patch: Partial<Form['otherPhones'][number]>) =>
    set(
      'otherPhones',
      form.otherPhones.map((p, at) => (at === i ? { ...p, ...patch } : p)),
    );

  const field = (
    id: Exclude<
      keyof Form,
      'source' | 'notes' | 'productsOfInterest' | 'otherPhones' | 'priority' | 'country'
    >,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`el-${id}`}>{label}</Label>
      <Input
        id={`el-${id}`}
        value={form[id]}
        aria-invalid={!!errors[id]}
        onChange={(e) => set(id, e.target.value)}
        {...props}
      />
      {errors[id] && <p className="text-danger text-xs">{errors[id]}</p>}
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !update.isPending && onClose()}>
      <DialogContent className={LEAD_DIALOG}>
        <div className="flex min-h-0 flex-col">
          <DialogHeader className="border-b p-4">
            <DialogTitle>Edit lead</DialogTitle>
            <DialogDescription>
              Changes here don’t alter proposals that were already created.
            </DialogDescription>
          </DialogHeader>
          <div className={LEAD_DIALOG_BODY}>
            {banner && (
              <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
                {banner}
              </p>
            )}
            <FormSection title="Contact">
              {field('name', 'Name', { maxLength: 120 })}
              {field('contactName', 'Point of contact name', { maxLength: 120 })}
              <div className="space-y-1.5">
                <Label htmlFor="el-phone">Phone</Label>
                <PhoneInput
                  key={form.country}
                  defaultDial={dialFor(form.country)}
                  id="el-phone"
                  value={form.phone}
                  aria-invalid={!!errors['phone']}
                  onChange={(v) => set('phone', v)}
                />
                {errors['phone'] && <p className="text-danger text-xs">{errors['phone']}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="el-altPhone">Alternate phone</Label>
                <PhoneInput
                  key={form.country}
                  defaultDial={dialFor(form.country)}
                  id="el-altPhone"
                  value={form.altPhone}
                  aria-invalid={!!errors['altPhone']}
                  onChange={(v) => set('altPhone', v)}
                />
                {errors['altPhone'] && <p className="text-danger text-xs">{errors['altPhone']}</p>}
              </div>
              <div className="sm:col-span-2">
                <div className="space-y-2">
                  <Label>Other numbers</Label>
                  {form.otherPhones.map((p, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={`Whose number ${i + 1}`}
                        placeholder="Whose? e.g. Wife"
                        className="w-36"
                        maxLength={40}
                        value={p.label}
                        onChange={(e) => setOther(i, { label: e.target.value })}
                      />
                      <div className="min-w-52 flex-1">
                        <PhoneInput
                          id={`el-other-${i}`}
                          value={p.phone}
                          onChange={(v) => setOther(i, { phone: v })}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove number ${i + 1}`}
                        onClick={() =>
                          set(
                            'otherPhones',
                            form.otherPhones.filter((_, at) => at !== i),
                          )
                        }
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  {errors['otherPhones'] && (
                    <p className="text-danger text-xs">{errors['otherPhones']}</p>
                  )}
                  {form.otherPhones.length < MAX_OTHER_PHONES && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        set('otherPhones', [...form.otherPhones, { label: '', phone: '' }])
                      }
                    >
                      <Plus /> Add number
                    </Button>
                  )}
                </div>
              </div>
              {field('email', 'Email', { type: 'email' })}
            </FormSection>
            <FormSection title="Location">
              <div className="space-y-1.5">
                <Label htmlFor="el-country">Country</Label>
                <CountrySelect
                  id="el-country"
                  value={form.country}
                  onChange={(v) => set('country', v)}
                />
              </div>
              {field('city', 'City', { maxLength: 500 })}
              <div className="sm:col-span-2">{field('address', 'Address', { maxLength: 500 })}</div>
            </FormSection>
            <FormSection title="Lead details">
              <div className="space-y-1.5">
                <Label htmlFor="el-source">Source</Label>
                <Select value={form.source} onValueChange={(v) => set('source', v as LeadSource)}>
                  <SelectTrigger id="el-source" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAD_SOURCES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {SOURCE_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="el-priority">Priority</Label>
                <PrioritySelect
                  id="el-priority"
                  value={form.priority}
                  onChange={(v) => set('priority', v)}
                />
              </div>
              <div className="sm:col-span-2">
                <div className="space-y-1.5">
                  <Label>Product of interest</Label>
                  <ProductInterestPicker
                    value={form.productsOfInterest}
                    onChange={(v) => set('productsOfInterest', v)}
                    disabled={update.isPending}
                  />
                </div>
              </div>
            </FormSection>
            <FormSection title="Notes">
              <div className="sm:col-span-2">
                <div className="space-y-1.5">
                  <Label htmlFor="el-notes">Notes</Label>
                  <Textarea
                    id="el-notes"
                    value={form.notes}
                    maxLength={2000}
                    onChange={(e) => set('notes', e.target.value)}
                  />
                  {errors['notes'] && <p className="text-danger text-xs">{errors['notes']}</p>}
                </div>
              </div>
            </FormSection>
          </div>
          <DialogFooter className={LEAD_DIALOG_FOOTER}>
            <Button variant="outline" onClick={onClose} disabled={update.isPending}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!changed || update.isPending}>
              {update.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
