'use client';

import {
  formatInternationalPhone,
  phoneSchema,
  type LeadDto,
  type ProposalDto,
  type SendProposalWhatsappResponseDto,
} from '@vastu/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, FileText, Hammer, Send, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLeadDesigns } from '@/lib/api/leads';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { PageBody } from '@/components/common/page-header';
import { ProductInterestPicker } from '@/components/leads/product-interest-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import { api, ApiError } from '@/lib/api/client';
import { signProposalFileUpload, useCreateProposal } from '@/lib/api/proposals';
import { formatINR } from '@/lib/format';
import { parseRupees } from '@/lib/hr';
import { uploadFileToTicket } from '@/lib/upload-file';
import { useProposalWhatsappTemplates } from '@/lib/api/proposals';
import { useProductTypes } from '@/lib/api/product-types';
import { fileKindOf } from './files-proposal';
import { copyLink } from './send-flow';
import {
  QuotationEditor,
  emptyQuote,
  quoteToBody,
  quoteTotals,
  type QuoteForm,
} from './quotation-editor';
import {
  CubicleMarket,
  CubicleTerms,
  newCubicleState,
  useCubicleBody,
  useCubicleOptions,
} from './cubicle-builder';

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

const niceName = (file: File) =>
  file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 120) || 'File';

const VALID_DAYS = 30;
const validUntil = () => new Date(Date.now() + VALID_DAYS * 86_400_000).toISOString().slice(0, 10);

type Mode = 'upload' | 'build';

/**
 * New proposal, in one place: a fixed-width centred card with a full-width Quotation builder /
 * Upload switch, so changing modes moves nothing sideways. No title to type: it is just
 * "Quotation", and the number identifies it.
 */
export function NewProposal({ lead }: { lead: LeadDto }) {
  const qc = useQueryClient();
  const create = useCreateProposal();
  // A lead interested in cubicles starts on the cubicle quotation.
  const wantsCubicle = lead.productsOfInterest.some((k) => k.includes('CUBICLE'));
  const estimateId = useSearchParams().get('estimateId');
  const estimates = useLeadDesigns(lead.id, !!estimateId, 'ESTIMATE');
  const estimate = estimates.data?.find((e) => e.id === estimateId && e.final && !e.deletedAt);
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = estimate?.media.filter((m) => selected.includes(m.publicId)) ?? [];
  const [mode, setMode] = useState<Mode>(estimateId ? 'upload' : 'build');
  const [isCubicle, setIsCubicle] = useState(wantsCubicle);
  const forCubicle = mode === 'build' && isCubicle;
  const [standardQuote, setStandardQuote] = useState<QuoteForm>(emptyQuote);
  const [cubicleQuote, setCubicleQuote] = useState<QuoteForm>(emptyQuote);
  const [market, setMarket] = useState(() => newCubicleState(lead.country));
  const cubicleBody = useCubicleBody(market);
  const cubicleOptions = useCubicleOptions(market);
  const { types: productList } = useProductTypes();
  const quote = forCubicle ? cubicleQuote : standardQuote;
  const built = mode !== 'upload';
  const [productTypes, setProductTypes] = useState<string[]>(lead.productsOfInterest);
  const [amount, setAmount] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Once the proposal exists the form is locked; a retry re-sends it and never creates a second.
  const [created, setCreated] = useState<ProposalDto | null>(null);
  const [filesDone, setFilesDone] = useState(false);
  const [phone, setPhone] = useState(lead.phone);
  const [attachPdf, setAttachPdf] = useState(true);
  const [result, setResult] = useState<SendProposalWhatsappResponseDto | null>(null);
  const requestId = useRef(newRequestId());
  // The PDF goes out with the template the server is set up with (nothing to choose here).
  const templates = useProposalWhatsappTemplates(built);
  const hasPdfTemplate = !!templates.data?.pdf;
  const parsedPhone = phoneSchema.safeParse(phone);
  const usePdf = built && attachPdf && hasPdfTemplate;
  const picker = useRef<HTMLInputElement>(null);
  const totals = quoteTotals(quote);
  const parsedAmount = amount.trim() ? parseRupees(amount) : null;
  const uploadTotal = parsedAmount?.ok ? parsedAmount.value : null;
  const busy = create.isPending || stage !== '' || !!created;

  async function attach(p: ProposalDto) {
    let n = 0;
    for (const file of files) {
      n += 1;
      setStage(`Uploading file ${n} of ${files.length}…`);
      const ticket = await signProposalFileUpload(p.id);
      const up = await uploadFileToTicket(ticket, file, () => {});
      const kind = fileKindOf(file);
      const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : undefined;
      await api<ProposalDto>(`/proposals/${p.id}/files`, {
        method: 'POST',
        body: {
          name: niceName(file),
          kind,
          publicId: up.publicId,
          bytes: up.bytes,
          ...(ext && ext.length <= 20 ? { format: ext } : {}),
          resourceType: kind === 'VIDEO' ? 'video' : (up.resourceType ?? 'raw'),
        },
      });
    }
  }

  async function send() {
    setError(null);
    if (!parsedPhone.success)
      return setError('Enter a valid mobile number for the chosen country code.');
    let body;
    if (!created) {
      if (built) {
        const q = quoteToBody(quote, forCubicle ? cubicleOptions : null);
        if (!q.ok) return setError(q.error);
        body = { items: q.items, discount: q.discount, gstPercent: q.gstPercent };
        if (forCubicle) {
          const c = cubicleBody(quote.rows);
          if (!c.ok) return setError(c.error);
          body = { ...body, cubicle: c.cubicle, terms: c.terms };
        }
      } else {
        if (parsedAmount && !parsedAmount.ok) return setError(parsedAmount.error);
        if (estimateId && !chosen.length) return setError('Select an estimate file to share.');
        if (!chosen.length && files.length === 0 && !parsedAmount?.ok)
          return setError('Add the quotation file or enter the quoted amount.');
        body = {
          ...(estimateId && {
            estimate: { id: estimateId, publicIds: chosen.map((m) => m.publicId) },
          }),
          items: [],
          discount: 0,
          gstPercent: 0 as const,
          ...(parsedAmount?.ok ? { quotedAmount: parsedAmount.value } : {}),
        };
      }
    }
    try {
      let p = created;
      if (!p) {
        setStage('Creating…');
        p = await create.mutateAsync({
          leadId: lead.id,
          kind: 'FILES',
          title: 'Quotation',
          // A cubicle quotation is typed as one, so it goes to the Cubicle project when won.
          productTypes: forCubicle
            ? productList.filter((t) => t.key.includes('CUBICLE') && !t.archived).map((t) => t.key)
            : productTypes,
          validUntil: new Date(validUntil()),
          ...body!,
        });
        setCreated(p);
      }
      if (!filesDone) {
        if (files.length > 0) await attach(p);
        setFilesDone(true);
      }
      setStage('Sending…');
      const res = await api<SendProposalWhatsappResponseDto>(`/proposals/${p.id}/send-whatsapp`, {
        method: 'POST',
        body: {
          phone: parsedPhone.data,
          requestId: requestId.current,
          ...(usePdf ? { attachPdf: true } : {}),
        },
      });
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      setResult(res);
      if (res.delivery !== 'not_configured') toast.success('Proposal sent');
    } catch (err) {
      requestId.current = newRequestId();
      setError(message(err) + (created ? ' Nothing was lost: press Send to try again.' : ''));
    } finally {
      setStage('');
    }
  }

  const total = built ? totals.total : uploadTotal;

  if (result && created) {
    const sent = result.delivery !== 'not_configured';
    return (
      <PageBody className="mx-auto w-full max-w-xl">
        <div className="bg-card shadow-card space-y-4 rounded-2xl border p-8 text-center">
          <Check className="text-success mx-auto size-9" aria-hidden />
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">
              {sent ? `Sent to ${formatInternationalPhone(result.sentTo)}` : 'Ready to share'}
            </h1>
            <p className="text-muted-foreground text-sm">
              {sent
                ? 'The lead is now “Proposal sent”. You will see here when they open it.'
                : 'Sending from here is not set up yet, so nothing was sent. Share the link yourself.'}
            </p>
          </div>
          <p className="bg-secondary tabular rounded-md p-2.5 text-xs break-all">
            {result.publicUrl}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => void copyLink(result.publicUrl)}>
              <Copy /> Copy link
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/proposals/${created.id}`}>View proposal</Link>
            </Button>
            <Button asChild>
              <Link href={`/leads/${lead.id}`}>Back to lead</Link>
            </Button>
          </div>
        </div>
      </PageBody>
    );
  }

  return (
    <PageBody className="mx-auto w-full max-w-3xl">
      <Link
        href={`/leads/${lead.id}`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {lead.name}
      </Link>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="bg-card shadow-card overflow-hidden rounded-2xl border"
      >
        <div className="border-b p-5 sm:p-6">
          <h1 className="text-xl font-semibold tracking-tight">New proposal</h1>
          {estimateId ? (
            <div className="mt-4 space-y-3 text-sm">
              <p className="font-medium">Choose final estimate files for {lead.name}</p>
              <p className="text-muted-foreground">
                Review each file before sharing. Exclude internal costs, margins and supplier
                details.
              </p>
              {estimates.isPending ? (
                <p>Loading estimate…</p>
              ) : !estimate?.media.length ? (
                <p role="alert">
                  Estimate unavailable. Return to the lead and check the final estimate.
                </p>
              ) : (
                estimate.media.map((m) => (
                  <div key={m.publicId} className="flex items-center justify-between gap-3">
                    <label className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={selected.includes(m.publicId)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, m.publicId]
                              : selected.filter((id) => id !== m.publicId),
                          )
                        }
                      />
                      <span className="break-all">{m.fileName || 'Estimate file'}</span>
                    </label>
                    <a
                      className="text-primary underline"
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Preview
                    </a>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              <p className="text-muted-foreground mt-0.5 text-sm">
                Send {lead.name} a quotation: upload one you already have, or build it here.
              </p>
              <div
                className="bg-secondary mt-4 grid w-full grid-cols-2 gap-1 rounded-xl p-1"
                role="radiogroup"
                aria-label="How to create the proposal"
              >
                {(
                  [
                    ['build', Hammer, 'Quotation builder', 'Items, rates, GST, PDF'],
                    ['upload', Upload, 'Upload quotation', 'Amount and files'],
                  ] as const
                ).map(([m, Icon, label, hint]) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => {
                      setMode(m);
                      setError(null);
                    }}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                      mode === m
                        ? 'bg-card shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-sm leading-tight font-medium">{label}</span>
                      <span className="text-muted-foreground block truncate text-[0.6875rem]">
                        {hint}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {mode === 'build' && (
            <fieldset className="mt-4 flex items-center gap-4 text-sm">
              <legend className="sr-only">Quotation for</legend>
              <span className="font-medium">Quotation for</span>
              {(['Normal', 'Cubicle'] as const).map((label) => (
                <label key={label} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="quote-for"
                    checked={isCubicle === (label === 'Cubicle')}
                    disabled={!!created}
                    onChange={() => setIsCubicle(label === 'Cubicle')}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          <div className="mt-4 space-y-1.5" hidden={forCubicle}>
            <Label htmlFor="np-types">Type (one or more)</Label>
            <ProductInterestPicker
              id="np-types"
              placeholder="Select types"
              value={productTypes}
              onChange={setProductTypes}
              disabled={!!created}
            />
          </div>
        </div>

        <div>
          <div className="min-w-0 space-y-5 p-5 sm:p-6">
            {forCubicle ? (
              <>
                <CubicleMarket
                  value={market}
                  onChange={setMarket}
                  quote={cubicleQuote}
                  onQuote={setCubicleQuote}
                  disabled={busy}
                />
                <QuotationEditor
                  value={cubicleQuote}
                  onChange={setCubicleQuote}
                  disabled={busy}
                  cubicle={cubicleOptions}
                />
                <CubicleTerms value={market} onChange={setMarket} disabled={busy} />
              </>
            ) : mode === 'build' ? (
              <QuotationEditor value={standardQuote} onChange={setStandardQuote} disabled={busy} />
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="np-amount">Final quoted amount (₹)</Label>
                  <Input
                    id="np-amount"
                    inputMode="numeric"
                    placeholder="e.g. 450000"
                    value={amount}
                    disabled={busy}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    Becomes the project’s order value when the lead is won.
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Attachments</Label>
                    <span className="text-muted-foreground text-xs">
                      PDF, images, videos or documents
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      setFiles((f) => [...f, ...Array.from(e.dataTransfer.files)]);
                    }}
                    className="hover:bg-secondary text-muted-foreground flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-8 text-sm"
                  >
                    <Upload className="size-5" aria-hidden />
                    <span className="text-foreground font-medium">Drag & drop files here</span>
                    or click to choose
                  </button>
                  <input
                    ref={picker}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]);
                      e.target.value = '';
                    }}
                  />
                  {files.length > 0 && (
                    <ul className="divide-y rounded-lg border">
                      {files.map((f, i) => (
                        <li
                          key={`${f.name}-${i}`}
                          className="flex items-center gap-2 px-3 py-2 text-sm"
                        >
                          <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{f.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${f.name}`}
                            disabled={busy}
                            onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <X className="size-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="space-y-3 border-t p-5 sm:p-6">
          <div className="space-y-1.5">
            <Label htmlFor="np-phone">Send to</Label>
            <PhoneInput
              id="np-phone"
              value={phone}
              aria-invalid={!parsedPhone.success}
              disabled={stage !== ''}
              onChange={setPhone}
            />
            <p className="text-muted-foreground text-xs">
              {lead.name}’s number. Changing it only affects this message.
            </p>
          </div>
          {built && hasPdfTemplate && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={attachPdf}
                onChange={(e) => setAttachPdf(e.target.checked)}
              />
              Attach the quotation as a PDF
            </label>
          )}
        </div>

        <div className="bg-card flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 sm:px-6">
          <div>
            <p className="text-muted-foreground text-xs">
              {built ? 'Grand total' : 'Quoted amount'}
            </p>
            <p className="tabular text-lg font-semibold">
              {total !== null ? formatINR(total) : '—'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {error && (
              <p role="alert" className="text-danger max-w-xs text-sm">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={
                stage !== '' || create.isPending || (!!estimateId && !created && !chosen.length)
              }
            >
              <Send /> {stage || 'Send on WhatsApp'}
            </Button>
          </div>
        </div>
      </form>
    </PageBody>
  );
}
