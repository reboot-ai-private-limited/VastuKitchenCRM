'use client';

import {
  createCustomerBodySchema,
  type CreateProjectBodyDto,
  type LeadDto,
} from '@vastu/contracts';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useDebounced } from '@/hooks/use-debounced';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useAddCustomer, useCustomers } from '@/lib/api/customers';
import { useLeads } from '@/lib/api/leads';
import { useProjectTypes } from '@/lib/api/project-types';
import { useCreateProject } from '@/lib/api/projects';
import { DEFAULT_FILTERS, STATUS_LABEL, formatPhone } from '@/lib/leads';
import { cn } from '@/lib/utils';

type Mode = 'lead' | 'customer' | 'new';

/** Who the project is for, when opened from a lead or customer page. */
export type NewProjectFor =
  | { kind: 'lead'; lead: LeadDto }
  | { kind: 'customer'; customer: { id: string; name: string; phone: string } };

/** Admin: a project for a lead (its customer is found or created) or for any existing customer. */
export function NewProjectDialog({
  open,
  onOpenChange,
  initial,
  initialTypeId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Opened from a lead or customer page: that one is already chosen. */
  initial?: NewProjectFor;
  /** Which kind of project is preselected (a suggestion from the lead's interests). */
  initialTypeId?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initial?.kind ?? 'lead');
  const [search, setSearch] = useState('');
  const [lead, setLead] = useState<LeadDto | null>(initial?.kind === 'lead' ? initial.lead : null);
  const [customer, setCustomer] = useState<{ id: string; name: string; phone: string } | null>(
    initial?.kind === 'customer' ? initial.customer : null,
  );
  const customerId = customer?.id ?? '';
  const [orderNumber, setOrderNumber] = useState('');
  const [name, setName] = useState(
    initial
      ? `${initial.kind === 'lead' ? initial.lead.name : initial.customer.name}’s project`
      : '',
  );
  const [site, setSite] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const types = useProjectTypes(open);
  const [typeId, setTypeId] = useState(initialTypeId ?? 'default');
  const create = useCreateProject();
  const addCustomer = useAddCustomer();
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const busy = create.isPending || addCustomer.isPending;

  const term = useDebounced(search.trim(), 300);
  // Won and lost leads too: a repeat job can start from any of them.
  const leadFilters = useMemo(() => ({ ...DEFAULT_FILTERS, search: term, showLost: true }), [term]);
  const leads = useLeads(leadFilters, open && mode === 'lead' && !lead);
  // Every customer account (not only those who already have a project).
  const customers = useCustomers(
    open && mode === 'customer' && !customer ? term : '',
    1,
    open && mode === 'customer' && !customer,
  );

  function reset() {
    setMode('lead');
    setSearch('');
    setLead(null);
    setCustomer(null);
    setName('');
    setOrderNumber('');
    setSite('');
    setValue('');
    setNewName('');
    setNewPhone('');
    setError(null);
  }
  function close(o: boolean) {
    if (busy) return;
    if (!o) reset();
    onOpenChange(o);
  }
  function pickLead(l: LeadDto) {
    setLead(l);
    if (!name) setName(`${l.name}’s project`);
  }

  const typed = newName.trim() !== '' && newPhone.replace(/\D/g, '').length >= 10;
  const who = mode === 'lead' ? lead?.id : mode === 'new' ? typed : customerId;
  const valueNum = value.trim() === '' ? undefined : Number(value.replace(/,/g, ''));
  const valueBad = valueNum !== undefined && (!Number.isInteger(valueNum) || valueNum < 0);
  const ready = !!who && name.trim() !== '' && !valueBad;

  async function submit() {
    setError(null);
    let forCustomer = customerId;
    if (mode === 'new') {
      const parsed = createCustomerBodySchema.safeParse({
        name: newName,
        phone: newPhone.replace(/[\s-]/g, ''),
      });
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the number.');
      try {
        const made = await addCustomer.mutateAsync(parsed.data);
        // The number is already someone's: show who, and let the Admin decide.
        if (made.name !== parsed.data.name) {
          setCustomer({ id: made.id, name: made.name, phone: made.phone });
          setMode('customer');
          return setError(
            `That number already belongs to ${made.name}. Press Create project to use them.`,
          );
        }
        forCustomer = made.id;
      } catch (e) {
        return setError(e instanceof ApiError ? e.message : 'Couldn’t add the customer.');
      }
    }
    const body: CreateProjectBodyDto = {
      ...(mode === 'lead' ? { leadId: lead!.id } : { customerId: forCustomer }),
      name: name.trim(),
      ...(orderNumber.trim() ? { orderNumber: orderNumber.trim() } : {}),
      projectTypeId: typeId,
      ...(site.trim() ? { siteAddress: site.trim() } : {}),
      ...(valueNum !== undefined ? { value: valueNum } : {}),
    };
    create.mutate(body, {
      onSuccess: (p) => {
        toast.success(`${p.name} created`);
        reset();
        onOpenChange(false);
        router.push(`/projects/${p.id}`);
      },
      onError: (e) =>
        setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'),
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Projects normally appear by themselves when a lead is won. Use this for repeat work or
            when automatic creation is off.
          </DialogDescription>
        </DialogHeader>

        <div
          role="tablist"
          aria-label="Customer source"
          className="bg-card inline-flex w-fit rounded-lg border p-0.5"
        >
          {(['lead', 'customer', 'new'] as const).map((m) => (
            <Button
              key={m}
              role="tab"
              aria-selected={mode === m}
              variant={mode === m ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
            >
              {m === 'lead' ? 'From a lead' : m === 'new' ? 'New customer' : 'Existing customer'}
            </Button>
          ))}
        </div>

        {mode === 'new' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="np-customer">Customer name</Label>
              <Input
                id="np-customer"
                value={newName}
                maxLength={120}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setName(e.target.value.trim() ? `${e.target.value.trim()}’s project` : '');
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="np-phone">Phone number</Label>
              <Input
                id="np-phone"
                inputMode="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
          </div>
        ) : mode === 'lead' ? (
          lead ? (
            <div className="bg-secondary flex items-center justify-between gap-3 rounded-lg p-3 text-sm">
              <span>
                <span className="font-semibold">{lead.name}</span>{' '}
                <span className="text-muted-foreground tabular">· {formatPhone(lead.phone)}</span>
              </span>
              <Button variant="ghost" size="sm" onClick={() => setLead(null)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                  aria-hidden
                />
                <Input
                  aria-label="Search leads"
                  placeholder="Search leads by name, phone or city"
                  className="pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">
                {leads.isPending ? (
                  <li className="p-3">
                    <Skeleton className="h-8 w-full" />
                  </li>
                ) : (leads.data?.items.length ?? 0) === 0 ? (
                  <li className="text-muted-foreground p-4 text-center text-sm">No leads found.</li>
                ) : (
                  leads.data!.items.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => pickLead(l)}
                        className="hover:bg-primary-soft/50 focus-visible:bg-primary-soft/50 flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left outline-none"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{l.name}</span>
                          <span className="tabular text-muted-foreground text-xs">
                            {formatPhone(l.phone)}
                          </span>
                        </span>
                        <span className="text-muted-foreground shrink-0 text-xs">
                          {STATUS_LABEL[l.status]}
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )
        ) : customer ? (
          <div className="bg-secondary flex items-center justify-between gap-3 rounded-lg p-3 text-sm">
            <span>
              <span className="font-semibold">{customer.name}</span>{' '}
              <span className="text-muted-foreground tabular">· {formatPhone(customer.phone)}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => setCustomer(null)}>
              Change
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                aria-hidden
              />
              <Input
                aria-label="Search customers"
                placeholder="Search customers by name or phone"
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">
              {customers.isPending ? (
                <li className="p-3">
                  <Skeleton className="h-8 w-full" />
                </li>
              ) : (customers.data?.items.length ?? 0) === 0 ? (
                <li className="text-muted-foreground p-4 text-center text-sm">
                  No customers found.
                </li>
              ) : (
                customers.data!.items.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomer({ id: c.id, name: c.name, phone: c.phone });
                        if (!name) setName(`${c.name}’s project`);
                      }}
                      className="hover:bg-primary-soft/50 focus-visible:bg-primary-soft/50 flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left outline-none"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{c.name}</span>
                        <span className="tabular text-muted-foreground text-xs">
                          {formatPhone(c.phone)}
                        </span>
                      </span>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        {c.projects.length} project{c.projects.length === 1 ? '' : 's'}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        <div
          className={cn('space-y-3', !who && 'pointer-events-none opacity-50')}
          aria-disabled={!who}
        >
          <div className="space-y-1.5">
            <Label htmlFor="np-name">Project name</Label>
            <Input
              id="np-name"
              value={name}
              maxLength={160}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-order">Order number (optional)</Label>
            <Input
              id="np-order"
              value={orderNumber}
              maxLength={64}
              placeholder="e.g. VK-0042"
              onChange={(e) => setOrderNumber(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-type">Kind of project</Label>
            <select
              id="np-type"
              className="border-input bg-card h-9 w-full rounded-md border px-2 text-sm"
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
            >
              {(types.data ?? [])
                .filter((t) => !t.archived)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
            <p className="text-muted-foreground text-xs">Decides which to-do list the project is given.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-site">Site address (optional)</Label>
            <Input
              id="np-site"
              value={site}
              maxLength={500}
              onChange={(e) => setSite(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="np-value">Value in ₹ (optional)</Label>
            <Input
              id="np-value"
              inputMode="numeric"
              value={value}
              aria-invalid={valueBad}
              onChange={(e) => setValue(e.target.value)}
            />
            {valueBad && <p className="text-danger text-xs">Enter whole rupees.</p>}
          </div>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!ready || busy}>
            {busy ? 'Creating…' : 'Create project'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
