'use client';

import { MAX_OTHER_PHONES, type LeadDto } from '@vastu/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { useAssignLead, useAssignOptions, useUpdateLead } from '@/lib/api/leads';
import type { WhatsappOwnerFilter } from '@/lib/api/whatsapp';
import { LeadSearch } from './lead-search';
import { RecipientFields, useRecipient } from './recipient';

const EVERYONE = 'everyone';

const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** Mine / All for a Sales leader, plus whose chats to show. */
export function InboxOwnerFilters({
  isAdmin,
  seesUnknown,
  value,
  onChange,
}: {
  isAdmin: boolean;
  /** Admin and the Sales team lead also handle numbers that are on no lead. */
  seesUnknown: boolean;
  value: WhatsappOwnerFilter;
  onChange: (v: WhatsappOwnerFilter) => void;
}) {
  const options = useAssignOptions().data;
  const mine = value.view === 'mine';
  return (
    <div className="space-y-2">
      {!isAdmin && (
        <div role="tablist" aria-label="Whose chats" className="bg-muted flex rounded-lg p-1">
          {(['mine', 'all'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={(value.view ?? 'all') === v}
              onClick={() => onChange({ view: v })}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium ${
                (value.view ?? 'all') === v ? 'bg-background shadow-sm' : 'text-muted-foreground'
              }`}
            >
              {v === 'mine' ? 'Mine' : 'All'}
            </button>
          ))}
        </div>
      )}
      {!mine && (
        <Select
          value={value.owner ?? EVERYONE}
          onValueChange={(v) => onChange({ ...value, owner: v === EVERYONE ? undefined : v })}
        >
          <SelectTrigger aria-label="Assigned to" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYONE}>Everyone</SelectItem>
            {options?.seesUnassigned && <SelectItem value="unassigned">Unassigned</SelectItem>}
            {seesUnknown && <SelectItem value="unknown">Unknown numbers</SelectItem>}
            {options?.salespeople.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

/** Hands the chat's lead to a sales person; every chat of that lead moves with it. */
export function AssignOwner({ leadId, ownerId }: { leadId: string; ownerId: string | null }) {
  const people = useAssignOptions().data?.salespeople ?? [];
  const assign = useAssignLead();
  const queryClient = useQueryClient();
  return (
    <Select
      value={people.some((p) => p.id === ownerId) ? ownerId! : ''}
      disabled={assign.isPending}
      onValueChange={(userId) =>
        assign.mutate(
          { id: leadId, userId },
          {
            onSuccess: () => {
              toast.success('Lead assigned');
              void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
            },
            onError: (e) => toast.error(errorText(e)),
          },
        )
      }
    >
      <SelectTrigger aria-label="Assign to" size="sm" className="w-36">
        <SelectValue placeholder="Assign to…" />
      </SelectTrigger>
      <SelectContent>
        {people.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AddToLead({ lead, phone, done }: { lead: LeadDto; phone: string; done: () => void }) {
  const [label, setLabel] = useState('');
  const update = useUpdateLead(lead.id);
  const queryClient = useQueryClient();
  const others = lead.otherPhones ?? [];
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate(
          { otherPhones: [...others, { label: label.trim(), phone }] },
          {
            onSuccess: () => {
              toast.success(`Number added to ${lead.name}`);
              void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
              done();
            },
            onError: (err) => toast.error(errorText(err)),
          },
        );
      }}
    >
      <span className="min-w-24 flex-1 text-sm font-medium">{lead.name}</span>
      <Input
        aria-label={`Whose number on ${lead.name}`}
        placeholder="Whose? e.g. Wife"
        className="w-36"
        maxLength={40}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />
      <Button
        type="submit"
        size="sm"
        disabled={!label.trim() || update.isPending || others.length >= MAX_OTHER_PHONES}
      >
        Add
      </Button>
    </form>
  );
}

function NewLeadForm({
  phone,
  name,
  done,
}: {
  phone: string;
  name: string | null;
  done: () => void;
}) {
  const recipient = useRecipient(null, { phone, name: name ?? '' });
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        recipient
          .resolve()
          .then(() => {
            toast.success('Saved as a lead');
            void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
            done();
          })
          .catch((err: unknown) => toast.error(errorText(err)))
          .finally(() => setBusy(false));
      }}
    >
      <RecipientFields recipient={recipient} hideSwitch />
      <Button type="submit" disabled={busy || !recipient.ready}>
        Save lead
      </Button>
    </form>
  );
}

/** Admin or Sales team lead: gives an unknown number a lead, new or existing, which decides who sees the chat. */
export function SaveToLeadDialog({
  phone,
  name,
  onClose,
}: {
  phone: string;
  name: string | null;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save {phone}</DialogTitle>
          <DialogDescription>The lead’s owner will see this chat.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="wa-existing">Add to an existing lead or customer</Label>
          <LeadSearch id="wa-existing">
            {(lead) => <AddToLead lead={lead} phone={phone} done={onClose} />}
          </LeadSearch>
        </div>
        <p className="text-muted-foreground text-sm">Or save it as a new lead:</p>
        <NewLeadForm phone={phone} name={name} done={onClose} />
      </DialogContent>
    </Dialog>
  );
}
