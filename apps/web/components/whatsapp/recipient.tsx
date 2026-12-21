'use client';

import { LEAD_SOURCES, createLeadBodySchema, type LeadSource } from '@vastu/contracts';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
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
import { ApiError } from '@/lib/api/client';
import { useAssignLead, useAssignOptions, useCreateLead } from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { SOURCE_LABEL } from '@/lib/leads';
import { LeadSearch, numbersOf } from './lead-search';

const NOBODY = 'nobody';

/**
 * Who a new chat goes to. Staff pick a number from a lead or customer; an Admin may also type a
 * new one, which is saved as a lead (with its owner) before anything is sent.
 */
export function useRecipient(
  preset: { phone?: string; name?: string } | null,
  /** Start on the new-number fields, filled in (saving an unknown chat). */
  fresh?: { phone: string; name: string },
) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [isNew, setIsNew] = useState(Boolean(fresh));
  const [picked, setPicked] = useState<{ phone: string; name: string } | null>(
    preset?.phone ? { phone: preset.phone, name: preset.name ?? '' } : null,
  );
  const [name, setName] = useState(fresh?.name ?? '');
  const [phone, setPhone] = useState(fresh?.phone ?? '');
  const [source, setSource] = useState<LeadSource>('OTHER');
  const [ownerId, setOwnerId] = useState(NOBODY);
  const create = useCreateLead();
  const assign = useAssignLead();
  // So a retry after a failed send does not try to add the same lead again.
  const saved = useRef<string | null>(null);

  const draft = createLeadBodySchema.safeParse({ name, phone, source });
  const ready = isNew ? draft.success : picked !== null;

  async function resolve(): Promise<{ phone: string; name?: string }> {
    if (!isNew) return { phone: picked!.phone, name: picked!.name || undefined };
    const body = draft.data!;
    if (saved.current !== body.phone) {
      const lead = await create.mutateAsync(body).catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 409) {
          throw new ApiError(
            409,
            err.code,
            'This number is already on a lead. Find it under “Lead or customer”.',
          );
        }
        throw err;
      });
      saved.current = body.phone;
      if (ownerId !== NOBODY) await assign.mutateAsync({ id: lead.id, userId: ownerId });
    }
    return { phone: body.phone, name: body.name };
  }

  return {
    isAdmin,
    isNew,
    setIsNew,
    picked,
    setPicked,
    name,
    setName,
    phone,
    setPhone,
    source,
    setSource,
    ownerId,
    setOwnerId,
    ready,
    resolve,
  };
}

export function RecipientFields({
  recipient: r,
  hideSwitch = false,
}: {
  recipient: ReturnType<typeof useRecipient>;
  hideSwitch?: boolean;
}) {
  const people = useAssignOptions(r.isAdmin && r.isNew).data?.salespeople ?? [];
  return (
    <div className="space-y-2">
      {r.isAdmin && !hideSwitch && (
        <div className="bg-muted flex rounded-lg p-1">
          {[false, true].map((isNew) => (
            <button
              key={String(isNew)}
              type="button"
              aria-pressed={r.isNew === isNew}
              onClick={() => r.setIsNew(isNew)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium ${
                r.isNew === isNew ? 'bg-background shadow-sm' : 'text-muted-foreground'
              }`}
            >
              {isNew ? 'New number' : 'Lead or customer'}
            </button>
          ))}
        </div>
      )}
      {r.isNew ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="wa-name">Name</Label>
            <Input id="wa-name" value={r.name} onChange={(e) => r.setName(e.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="wa-phone">Phone number</Label>
            <PhoneInput id="wa-phone" value={r.phone} onChange={r.setPhone} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wa-source">Source</Label>
            <Select value={r.source} onValueChange={(v) => r.setSource(v as LeadSource)}>
              <SelectTrigger id="wa-source" className="w-full">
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
          <div className="space-y-1">
            <Label htmlFor="wa-owner">Assign to</Label>
            <Select value={r.ownerId} onValueChange={r.setOwnerId}>
              <SelectTrigger id="wa-owner" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NOBODY}>Nobody yet</SelectItem>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : r.picked ? (
        <div className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
          <span>
            To {r.picked.name && <strong>{r.picked.name}</strong>} {r.picked.phone}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => r.setPicked(null)}>
            Change
          </Button>
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor="wa-lead">Lead or customer</Label>
          <LeadSearch id="wa-lead">
            {(lead) => (
              <div className="space-y-1">
                <p className="text-sm font-medium">{lead.name}</p>
                <div className="flex flex-wrap gap-1">
                  {numbersOf(lead).map((n) => (
                    <Button
                      key={n.phone}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => r.setPicked({ phone: n.phone, name: lead.name })}
                    >
                      {n.label}: {n.phone}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </LeadSearch>
        </div>
      )}
    </div>
  );
}
