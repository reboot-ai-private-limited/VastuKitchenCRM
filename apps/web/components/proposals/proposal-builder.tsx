'use client';

import {
  findBuiltinTemplate,
  DEFAULT_PROPOSAL_TEMPLATE_KEY,
  type LeadDto,
  type ProposalDto,
} from '@vastu/contracts';
import { Save, Send, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { PageBody } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { useProposalTemplate } from '@/lib/api/proposal-templates';
import { useCreateProposal, useUpdateProposal } from '@/lib/api/proposals';
import {
  buildBody,
  computeTotals,
  formFromProposal,
  emptyForm,
  previewDiscount,
  previewItems,
  type FormErrors,
  type ProposalForm,
} from '@/lib/proposals';
import { cn } from '@/lib/utils';
import { DeleteProposalDialog } from './delete-proposal-dialog';
import { TemplatePicker } from './render/template-picker';
import { TemplateDocument } from './render/template-document';

const signature = (f: ProposalForm) =>
  JSON.stringify({
    ...f,
    items: f.items.map((i) => [i.title, i.description, i.quantity, i.unitPrice]),
  });

/**
 * Left: the form. Right: the proposal exactly as the customer will see it, updating as you type.
 * Below `lg` the two are tabs. Drafts only: a sent proposal is frozen and gets the read-only view.
 */
export function ProposalBuilder({
  proposal,
  lead,
  onSend,
}: {
  proposal: ProposalDto | null;
  lead: LeadDto | null;
  onSend: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ProposalForm>(() =>
    proposal ? formFromProposal(proposal) : emptyForm(),
  );
  const [saved, setSaved] = useState<string | null>(() =>
    proposal ? signature(formFromProposal(proposal)) : null,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const create = useCreateProposal();
  const update = useUpdateProposal(proposal?.id ?? '');
  // The saved snapshot while the design is unchanged; otherwise the chosen one (built-ins are bundled).
  const chosen = useProposalTemplate(
    proposal?.templateKey === form.templateKey || findBuiltinTemplate(form.templateKey)
      ? null
      : form.templateKey,
  );
  const template =
    (proposal?.templateKey === form.templateKey ? proposal.template : null) ??
    findBuiltinTemplate(form.templateKey) ??
    chosen.data ??
    findBuiltinTemplate(DEFAULT_PROPOSAL_TEMPLATE_KEY)!;
  const saving = create.isPending || update.isPending;
  const dirty = saved === null || signature(form) !== saved;

  // Leaving with unsaved work is the one thing a half-built quote should never do silently.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const set = <K extends keyof ProposalForm>(k: K, v: ProposalForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const totals = useMemo(() => {
    const items = previewItems(form);
    return { items, ...computeTotals(items, previewDiscount(form)) };
  }, [form]);

  /** Saves; with `thenSend`, opens the WhatsApp confirmation once it is saved. */
  function save(thenSend = false) {
    setBanner(null);
    if (thenSend && proposal && !dirty) return onSend();
    const built = buildBody(form, proposal ? null : (lead?.id ?? null));
    if (!built.ok) {
      setErrors(built.errors);
      setBanner('Fix the highlighted fields to save.');
      setPane('edit');
      return;
    }
    setErrors({});
    const onError = (e: unknown) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length > 0) setErrors(e.fieldErrors);
      setBanner(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
    };
    if (!proposal) {
      if (!built.create) return;
      create.mutate(built.create, {
        onSuccess: (p) => {
          setSaved(signature(form));
          toast.success(`Draft ${p.number} saved`);
          router.replace(`/proposals/${p.id}${thenSend ? '?send=1' : ''}`);
        },
        onError,
      });
    } else {
      update.mutate(built.update, {
        onSuccess: () => {
          setSaved(signature(form));
          toast.success('Draft saved');
          if (thenSend) onSend();
        },
        onError,
      });
    }
  }

  const err = (k: string) => errors[k];
  const errText = (k: string) => err(k) && <p className="text-danger mt-1 text-xs">{err(k)}</p>;

  const customer =
    proposal?.customer ??
    (lead ? { name: lead.name, phone: lead.phone, city: lead.city, siteAddress: null } : null);

  return (
    <PageBody>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">
            {proposal ? `Brochure draft ${proposal.number}` : 'New brochure'}
          </h1>
          <p className="text-muted-foreground text-sm" aria-live="polite">
            {customer ? `For ${customer.name}` : ''}
            {customer ? ' · ' : ''}
            {saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {proposal && (
            <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 /> Delete draft
            </Button>
          )}
          <Button variant="outline" onClick={() => save()} disabled={saving || !dirty}>
            <Save /> {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button onClick={() => save(true)} disabled={saving}>
            <Send /> Save &amp; send on WhatsApp
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Edit or preview"
        className="bg-card shadow-card inline-flex rounded-lg border p-0.5 lg:hidden"
      >
        {(['edit', 'preview'] as const).map((p) => (
          <Button
            key={p}
            role="tab"
            aria-selected={pane === p}
            variant={pane === p ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setPane(p)}
          >
            {p === 'edit' ? 'Edit' : 'Preview'}
          </Button>
        ))}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className={cn('space-y-5', pane !== 'edit' && 'hidden lg:block')}>
          {banner && (
            <p role="alert" className="bg-danger-soft text-danger rounded-md p-3 text-sm">
              {banner}
            </p>
          )}
          <Section title="Customer">
            {customer ? (
              <p className="text-sm">
                <span className="font-semibold">{customer.name}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {customer.phone}
                  {customer.city ? ` · ${customer.city}` : ''}
                </span>
              </p>
            ) : null}
            <p className="text-muted-foreground text-xs">
              Copied from the lead when the brochure was created. Later edits to the lead don’t
              change it.
            </p>
          </Section>

          <Section title="Details">
            <TemplatePicker value={form.templateKey} onChange={(k) => set('templateKey', k)} />
            <div>
              <Label htmlFor="p-title">Title</Label>
              <Input
                id="p-title"
                value={form.title}
                maxLength={200}
                aria-invalid={!!err('title')}
                onChange={(e) => set('title', e.target.value)}
              />
              {errText('title')}
            </div>
            <div>
              <Label htmlFor="p-site">Site address</Label>
              <Input
                id="p-site"
                value={form.siteAddress}
                maxLength={500}
                onChange={(e) => set('siteAddress', e.target.value)}
              />
              {errText('siteAddress')}
            </div>
          </Section>

          <Section title="Notes, terms and validity">
            <div>
              <Label htmlFor="p-notes">Notes</Label>
              <Textarea
                id="p-notes"
                rows={3}
                value={form.notes}
                maxLength={2000}
                onChange={(e) => set('notes', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="p-terms">Terms</Label>
              <Textarea
                id="p-terms"
                rows={5}
                value={form.terms}
                maxLength={5000}
                placeholder={
                  proposal ? undefined : 'Leave empty to use the company’s default terms'
                }
                onChange={(e) => set('terms', e.target.value)}
              />
            </div>
            <div className="max-w-48">
              <Label htmlFor="p-valid">Valid until</Label>
              <Input
                id="p-valid"
                type="date"
                value={form.validUntil}
                onChange={(e) => set('validUntil', e.target.value)}
              />
              {errText('validUntil')}
            </div>
          </Section>
        </div>

        <div className={cn('lg:sticky lg:top-20', pane !== 'preview' && 'hidden lg:block')}>
          <p className="text-muted-foreground mb-2 text-xs font-medium">
            Live preview: what the customer will see
          </p>
          {/* A fixed-height window: the pages scroll inside it, like the chat, so the form never moves. */}
          <div className="bg-secondary/60 max-h-[calc(100dvh-9rem)] min-h-80 space-y-0 overflow-y-auto overscroll-contain rounded-xl border p-3">
            <TemplateDocument
              template={template}
              doc={{
                number: proposal?.number,
                title: form.title.trim() || 'Untitled brochure',
                issuedAt: proposal?.createdAt ?? null,
                validUntil: form.validUntil || null,
                customer: {
                  name: customer?.name ?? '',
                  city: customer?.city ?? null,
                  siteAddress: form.siteAddress.trim() || null,
                },
                items: totals.items.map((i, n) => ({ ...i, lineTotal: totals.lines[n] ?? 0 })),
                subtotal: totals.subtotal,
                discount: previewDiscount(form),
                total: totals.total,
                notes: form.notes.trim() || null,
                terms:
                  form.terms.trim() ||
                  (proposal ? '' : 'The company’s default terms will appear here.'),
                sentBy: proposal?.createdBy?.name ?? null,
              }}
            />
          </div>
        </div>
      </div>

      {confirmDelete && proposal && (
        <DeleteProposalDialog
          proposal={proposal}
          onClose={() => setConfirmDelete(false)}
          onError={setBanner}
          onDeleted={() => {
            setSaved(signature(form)); // nothing left to lose: don't warn on the way out
            router.replace('/brochures');
          }}
        />
      )}
    </PageBody>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-card shadow-card space-y-3 rounded-xl border p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}
