'use client';

import type { LeadDto, ProposalDto } from '@vastu/contracts';
import { ArrowLeft, FileText, Hammer, Receipt, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { PageBody } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api/client';
import { signProposalFileUpload, useCreateProposal } from '@/lib/api/proposals';
import { formatDate, formatINR } from '@/lib/format';
import { PRODUCT_OF_INTEREST_LABEL } from '@/lib/leads';
import { parseRupees } from '@/lib/hr';
import { uploadFileToTicket } from '@/lib/upload-file';
import { fileKindOf } from './files-proposal';
import {
  QuotationEditor,
  emptyQuote,
  quoteToBody,
  quoteTotals,
  type QuoteForm,
} from './quotation-editor';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/** "Modular Kitchen Quotation", from what the customer asked about. */
export function autoTitle(lead: Pick<LeadDto, 'productsOfInterest'>): string {
  const first = lead.productsOfInterest[0];
  return first ? `${PRODUCT_OF_INTEREST_LABEL[first]} Quotation` : 'Quotation';
}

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
 * New proposal, in one place: a fixed-width centred card with a mode switch, the form on the left
 * and a live quotation on the right, so switching modes moves nothing sideways. The title is made
 * for you from the lead's product of interest.
 */
export function NewProposal({ lead }: { lead: LeadDto }) {
  const router = useRouter();
  const create = useCreateProposal();
  const [mode, setMode] = useState<Mode>('build');
  const [quote, setQuote] = useState<QuoteForm>(emptyQuote);
  const [amount, setAmount] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const title = autoTitle(lead);
  const totals = quoteTotals(quote);
  const parsedAmount = amount.trim() ? parseRupees(amount) : null;
  const uploadTotal = parsedAmount?.ok ? parsedAmount.value : null;
  const busy = create.isPending || stage !== '';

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let body;
    if (mode === 'build') {
      const q = quoteToBody(quote);
      if (!q.ok) return setError(q.error);
      body = { items: q.items, discount: q.discount, gstPercent: q.gstPercent };
    } else {
      if (parsedAmount && !parsedAmount.ok) return setError(parsedAmount.error);
      body = {
        items: [],
        discount: 0,
        gstPercent: 0 as const,
        ...(parsedAmount?.ok ? { quotedAmount: parsedAmount.value } : {}),
      };
    }
    try {
      setStage('Creating…');
      const p = await create.mutateAsync({
        leadId: lead.id,
        kind: 'FILES',
        title,
        validUntil: new Date(validUntil()),
        ...body,
      });
      if (files.length > 0) {
        try {
          await attach(p);
        } catch (err) {
          toast.error(
            `Some files did not upload: ${message(err)} You can add them on the next page.`,
          );
        }
      }
      router.replace(`/proposals/${p.id}`);
    } catch (err) {
      setError(message(err));
    } finally {
      setStage('');
    }
  }

  const total = mode === 'build' ? totals.total : uploadTotal;

  return (
    <PageBody className="mx-auto w-full max-w-5xl">
      <Link
        href={`/leads/${lead.id}`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {lead.name}
      </Link>

      <form onSubmit={submit} className="bg-card shadow-card overflow-hidden rounded-2xl border">
        <div className="border-b p-5 sm:p-6">
          <h1 className="text-xl font-semibold tracking-tight">New proposal</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Send {lead.name} a quotation: upload one you already have, or build it here.
          </p>
          <div
            className="bg-secondary mt-4 grid max-w-md grid-cols-2 gap-1 rounded-xl p-1"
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
                  mode === m ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm leading-tight font-medium">{label}</span>
                  <span className="text-muted-foreground block truncate text-[11px]">{hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5 p-5 sm:p-6">
            {mode === 'build' ? (
              <QuotationEditor value={quote} onChange={setQuote} disabled={busy} />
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

          <aside
            className="bg-secondary/50 border-t p-5 lg:border-t-0 lg:border-l"
            aria-label="Quotation preview"
          >
            <p className="text-muted-foreground mb-3 flex items-center gap-1.5 text-xs font-medium">
              <Receipt className="size-3.5" aria-hidden /> Live preview
            </p>
            <div className="bg-card space-y-3 rounded-lg border p-4 text-xs shadow-sm lg:sticky lg:top-20">
              <div className="flex items-start justify-between border-b pb-2">
                <div>
                  <p className="text-primary text-sm font-semibold">Vastu Kitchen</p>
                  <p className="text-muted-foreground">Modular Kitchen & Furniture</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">QUOTATION</p>
                  <p className="text-muted-foreground">{formatDate(new Date())}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-primary text-[10px] uppercase">Prepared for</p>
                  <p className="font-medium">{lead.name}</p>
                  {lead.city && <p className="text-muted-foreground">{lead.city}</p>}
                </div>
                <div>
                  <p className="text-primary text-[10px] uppercase">Project</p>
                  <p className="font-medium">{title}</p>
                  <p className="text-muted-foreground">Valid {VALID_DAYS} days</p>
                </div>
              </div>
              {mode === 'build' ? (
                <>
                  <ul className="divide-y">
                    {quote.rows
                      .filter((r) => r.title.trim())
                      .map((r) => (
                        <li key={r.key} className="flex justify-between gap-2 py-1.5">
                          <span className="min-w-0 truncate">
                            {r.title}
                            <span className="text-muted-foreground">
                              {' '}
                              · {r.quantity || 0} {r.unit}
                            </span>
                          </span>
                          <span className="tabular shrink-0">
                            {formatINR(
                              Math.round(
                                (Number(r.quantity.replace(/,/g, '')) || 0) *
                                  Math.round(Number(r.rate.replace(/,/g, '')) || 0),
                              ),
                            )}
                          </span>
                        </li>
                      ))}
                    {quote.rows.every((r) => !r.title.trim()) && (
                      <li className="text-muted-foreground py-3 text-center">
                        Items you add appear here.
                      </li>
                    )}
                  </ul>
                  <div className="space-y-1 border-t pt-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal</span>
                      <span className="tabular">{formatINR(totals.subtotal)}</span>
                    </div>
                    {totals.subtotal - totals.taxable > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Discount</span>
                        <span className="tabular">
                          − {formatINR(totals.subtotal - totals.taxable)}
                        </span>
                      </div>
                    )}
                    {quote.gst > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">GST ({quote.gst}%)</span>
                        <span className="tabular">{formatINR(totals.taxAmount)}</span>
                      </div>
                    )}
                    <div className="text-primary flex justify-between pt-1 text-sm font-semibold">
                      <span>Total</span>
                      <span className="tabular">{formatINR(totals.total)}</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-2 border-t pt-2">
                  <div className="flex justify-between text-sm font-semibold">
                    <span>Quoted amount</span>
                    <span className="tabular text-primary">
                      {uploadTotal !== null ? formatINR(uploadTotal) : '—'}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    {files.length === 0
                      ? 'Your uploaded quotation and files are shared as they are.'
                      : `${files.length} file${files.length === 1 ? '' : 's'} will be shared.`}
                  </p>
                </div>
              )}
            </div>
          </aside>
        </div>

        <div className="bg-card flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 sm:px-6">
          <div>
            <p className="text-muted-foreground text-xs">
              {mode === 'build' ? 'Grand total' : 'Quoted amount'}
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
            <Button type="submit" disabled={busy}>
              {busy
                ? stage || 'Creating…'
                : mode === 'build'
                  ? 'Create quotation'
                  : 'Create proposal'}
            </Button>
          </div>
        </div>
      </form>
    </PageBody>
  );
}
