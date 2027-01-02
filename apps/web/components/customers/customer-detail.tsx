'use client';

import { MAX_CUSTOMER_ADDITIONAL_PHONES, phoneSchema } from '@vastu/contracts';
import { ArrowLeft, FileText, FolderKanban, Phone, Plus, Rocket, UserRound, X } from 'lucide-react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { NotFoundView } from '@/components/common/not-found-view';
import { PageBody } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { Timeline } from '@/components/leads/lead-detail';
import { AssignDialog } from '@/components/leads/lead-dialogs';
import { TeamCard } from '@/components/leads/team-card';
import { LeadOtherNumbers } from '@/components/whatsapp/number-with-chat';
import { WhatsappButton } from '@/components/whatsapp/open-chat-button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CustomerAddress } from './customer-address';
import { RemoveCustomerButton } from './remove-customer-button';
import { CustomerBilling } from './customer-billing';
import { CustomerTags } from './customer-tags';
import { PhoneInput } from '@/components/ui/phone-input';
import { Skeleton } from '@/components/ui/skeleton';
import { NewProjectDialog } from '@/components/projects/new-project-dialog';
import { ApiError } from '@/lib/api/client';
import {
  useAddCustomerPhone,
  useCustomer,
  useCustomerPhones,
  useEnsureCustomerRecord,
  useRemoveCustomerPhone,
  useStartNewProject,
} from '@/lib/api/customers';
import { AccessCard } from '@/components/sign-ins/access-card';
import { useLead } from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { initials, relativeAge } from '@/lib/format';
import { formatPhone, leadPermissions, telUrl } from '@/lib/leads';

export function CustomerDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const q = useCustomer(id);
  const phones = useCustomerPhones(id);
  const addPhone = useAddCustomerPhone(id);
  const removePhone = useRemoveCustomerPhone(id);
  const router = useRouter();
  const start = useStartNewProject(id);
  const [confirm, setConfirm] = useState(false);
  // "Create project now": the project at once, without taking the lead back through the pipeline.
  const [creating, setCreating] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [phoneErr, setPhoneErr] = useState<string | null>(null);
  const canEditPhones = user?.role === 'ADMIN' || user?.role === 'SALES';

  if (q.isError && q.error instanceof ApiError && q.error.isNotFound) return <NotFoundView />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.isPending)
    return (
      <PageBody>
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </PageBody>
    );
  const c = q.data;
  // Their lead is in the pipeline for a new project: planning continues there.
  const leadId = c.leadId;
  const inProgress = !!leadId && c.leadStatus !== 'WON' && c.leadStatus !== 'LOST';

  return (
    <PageBody>
      <Link
        href="/customers"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> Customers
      </Link>

      <header className="bg-card shadow-card flex flex-wrap items-start gap-4 rounded-xl border p-4">
        <Avatar className="size-14 shrink-0">
          <AvatarFallback className="text-lg">{initials(c.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">{c.name}</h1>
          <p className="text-muted-foreground tabular text-sm">{formatPhone(c.phone)}</p>
          {c.leadId && <CustomerAddress customer={c} />}
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <UserRound className="size-3.5" aria-hidden />
            {c.owner ? `Owner: ${c.owner.name}` : 'No owner'} · active{' '}
            {relativeAge(c.lastActivityAt)}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {c.phone ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <a href={telUrl(c.phone)}>
                    <Phone /> Call
                  </a>
                </Button>
                <WhatsappButton phone={c.phone} name={c.name} size="sm" />
              </>
            ) : (
              c.leadId && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/leads/${c.leadId}`}>
                    <Phone /> Add a number
                  </Link>
                </Button>
              )
            )}
          </div>
          {c.leadId && (
            <LeadOtherNumbers
              leadId={c.leadId}
              name={c.name}
              loginNumbers={phones.data?.additionalPhones}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AssignOwner customerId={c.id} leadId={leadId} hasOwner={!!c.owner} />
          {leadId && (
            <Button variant="outline" asChild>
              <Link href={`/leads/${leadId}`}>Open lead</Link>
            </Button>
          )}
          {leadId && (
            <Button variant="outline" asChild>
              <Link href={`/leads/${leadId}?tab=documents`}>Documents</Link>
            </Button>
          )}
          {!c.valid && user?.role === 'ADMIN' && (
            <RemoveCustomerButton
              id={c.id}
              name={c.name}
              onRemoved={() => router.push('/customers')}
            />
          )}
          {leadId && !inProgress && (
            <Button
              variant={user?.role === 'ADMIN' ? 'outline' : 'default'}
              onClick={() => setConfirm(true)}
            >
              <Rocket /> Start new project
            </Button>
          )}
          {leadId && canEditPhones && (
            <Button
              variant="outline"
              disabled={start.isPending}
              onClick={() => {
                const open = () => router.push(`/proposals/new?leadId=${leadId}`);
                if (inProgress) return open();
                // A quotation for more work: their lead goes back into the pipeline first.
                start.mutate(undefined, {
                  onSuccess: () => {
                    toast.success('New project started');
                    open();
                  },
                  onError: (e) =>
                    toast.error(
                      e instanceof ApiError ? e.message : 'Couldn’t start a new project.',
                    ),
                });
              }}
            >
              <FileText /> New proposal
            </Button>
          )}
          {user?.role === 'ADMIN' && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Create project now
            </Button>
          )}
        </div>
      </header>
      {creating && (
        <NewProjectDialog
          open
          onOpenChange={(o) => !o && setCreating(false)}
          initial={{ kind: 'customer', customer: { id: c.id, name: c.name, phone: c.phone } }}
        />
      )}

      {leadId && <CustomerTeam leadId={leadId} />}

      {!leadId && (
        <div className="border-warning/30 bg-warning-soft/30 rounded-xl border p-4 text-sm">
          {c.valid
            ? 'No lead is linked to this customer yet. Assign them to add their contact details, team and timeline.'
            : 'No lead and no project: this is an empty account. It still holds the phone number, so it cannot be used for someone new until it is removed.'}
        </div>
      )}

      {inProgress && (
        <div className="border-warning/30 bg-warning-soft/30 flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm">
          <p className="min-w-0 flex-1">
            {c.projectsCount > 0
              ? 'A new project is being planned.'
              : 'Their first project is being planned.'}{' '}
            Visits and proposals continue on their lead, on this same timeline.
          </p>
          {c.leadStatus && <StatusBadge kind="lead" value={c.leadStatus} />}
          <Button size="sm" asChild>
            <Link href={`/leads/${leadId}`}>Continue on the lead</Link>
          </Button>
        </div>
      )}

      <CustomerTags customer={c} canEdit={canEditPhones} />

      <CustomerBilling id={c.id} />

      <section aria-label="Login numbers" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Login numbers</h2>
          <span className="text-muted-foreground tabular text-xs">
            {(phones.data?.additionalPhones.length ?? 0) + 1} / {MAX_CUSTOMER_ADDITIONAL_PHONES + 1}
          </span>
        </div>
        <div className="bg-card shadow-card space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap gap-2">
            <span className="bg-secondary text-secondary-foreground tabular inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium">
              <Phone className="size-3" aria-hidden /> {formatPhone(c.phone)}
              <span className="text-muted-foreground font-normal">Primary</span>
            </span>
            {phones.data?.additionalPhones.map((p) => (
              <span
                key={p}
                className="bg-secondary text-secondary-foreground tabular inline-flex items-center gap-1.5 rounded-full py-1 pr-2 pl-3 text-xs font-medium"
              >
                <Phone className="size-3" aria-hidden /> {formatPhone(p)}
                {canEditPhones && (
                  <button
                    type="button"
                    disabled={removePhone.isPending}
                    aria-label={`Remove ${formatPhone(p)}`}
                    onClick={() =>
                      removePhone.mutate(p, {
                        onSuccess: () => toast.success('Login number removed'),
                        onError: (er) =>
                          toast.error(
                            er instanceof ApiError ? er.message : 'Could not remove number',
                          ),
                      })
                    }
                    className="hover:bg-foreground/10 rounded-full p-0.5 transition-colors"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                )}
              </span>
            ))}
          </div>

          {canEditPhones &&
            (phones.data?.additionalPhones.length ?? 0) < MAX_CUSTOMER_ADDITIONAL_PHONES && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPhoneErr(null);
                  const parsed = phoneSchema.safeParse(newPhone);
                  if (!parsed.success) {
                    setPhoneErr(parsed.error.issues[0]?.message ?? 'Enter a valid mobile number.');
                    return;
                  }
                  addPhone.mutate(parsed.data, {
                    onSuccess: () => {
                      toast.success('Login number added');
                      setNewPhone('');
                    },
                    onError: (er) =>
                      setPhoneErr(
                        er instanceof ApiError ? er.message : 'Could not add login number.',
                      ),
                  });
                }}
                className="space-y-1.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <PhoneInput
                    value={newPhone}
                    onChange={setNewPhone}
                    disabled={addPhone.isPending}
                    className="w-full max-w-xs"
                  />
                  <Button type="submit" size="sm" disabled={addPhone.isPending || !newPhone.trim()}>
                    <Plus /> {addPhone.isPending ? 'Adding…' : 'Add login number'}
                  </Button>
                </div>
                {phoneErr && <p className="text-danger text-xs">{phoneErr}</p>}
              </form>
            )}
        </div>
      </section>

      <AccessCard userId={c.id} kind="customer" />

      <section aria-label="Projects" className="space-y-3">
        <h2 className="text-sm font-semibold">
          Projects{' '}
          <span className="text-muted-foreground tabular font-normal">· {c.projectsCount}</span>
        </h2>
        {c.projects.length === 0 ? (
          <p className="text-muted-foreground bg-card shadow-card rounded-xl border p-4 text-sm">
            No project yet. Use “Start new project” to plan their first one.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {c.projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/projects/${p.id}`}
                  className="bg-card shadow-card hover:shadow-card-hover focus-visible:ring-ring flex items-start gap-3 rounded-xl border p-4 transition-all outline-none hover:-translate-y-px focus-visible:ring-2"
                >
                  <FolderKanban
                    className="text-muted-foreground mt-0.5 size-5 shrink-0"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.name}</span>
                    {p.orderNumber && <span className="block break-all text-xs">Order {p.orderNumber}</span>}
                    <span className="text-muted-foreground block text-xs">
                      started {relativeAge(p.createdAt)}
                    </span>
                  </span>
                  <StatusBadge kind="project" value={p.stage} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {leadId && (
        <section aria-label="Timeline" className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Timeline</h2>
            <p className="text-muted-foreground text-xs">
              Calls, visits, proposals and projects, all in one place. It is the same as their
              lead’s timeline.
            </p>
          </div>
          <div className="bg-card shadow-card overflow-hidden rounded-xl border">
            <Timeline id={leadId} />
          </div>
        </section>
      )}

      <Dialog open={confirm} onOpenChange={(o) => !start.isPending && setConfirm(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a new project for {c.name}?</DialogTitle>
            <DialogDescription>
              Their lead goes back to New so you can plan a visit and send a proposal. Nothing is
              copied: it stays on the same timeline, and when you mark it Won, another project is
              created.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={start.isPending} onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              disabled={start.isPending}
              onClick={() =>
                start.mutate(undefined, {
                  onSuccess: (updated) => {
                    toast.success('New project started');
                    setConfirm(false);
                    router.push(updated.leadId ? `/leads/${updated.leadId}` : '/customers');
                  },
                  onError: (e) => {
                    setConfirm(false);
                    toast.error(e instanceof ApiError ? e.message : 'Couldn’t start it.');
                  },
                })
              }
            >
              {start.isPending ? 'Starting…' : 'Start new project'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageBody>
  );
}

/**
 * Admin and the Sales leader hand a customer to someone: the owner is the lead's owner. A customer
 * with no lead gets one first, then the same dialog opens.
 */
function AssignOwner({
  customerId,
  leadId,
  hasOwner,
}: {
  customerId: string;
  leadId: string | null;
  hasOwner: boolean;
}) {
  const { user } = useAuth();
  const can = leadPermissions(user?.role, user?.isLead);
  const lead = useLead(leadId ?? '', !!leadId);
  const ensure = useEnsureCustomerRecord(customerId);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!can.assign) return null;
  return (
    <>
      <Button
        disabled={ensure.isPending || (!!leadId && !lead.data)}
        onClick={() => {
          if (leadId) return setOpen(true);
          ensure.mutate(undefined, {
            onSuccess: () => setOpen(true),
            onError: (e) =>
              toast.error(e instanceof ApiError ? e.message : 'Couldn’t assign them.'),
          });
        }}
      >
        <UserRound /> {hasOwner ? 'Change owner' : 'Assign'}
      </Button>
      {open && lead.data && (
        <AssignDialog
          lead={lead.data}
          onClose={() => {
            setOpen(false);
            void qc.invalidateQueries({ queryKey: ['customers'] });
          }}
        />
      )}
    </>
  );
}

/** The same team as on their lead; a customer is usually Won, and people can still be added. */
function CustomerTeam({ leadId }: { leadId: string }) {
  const lead = useLead(leadId);
  return lead.data ? <TeamCard lead={lead.data} locked={false} /> : null;
}
