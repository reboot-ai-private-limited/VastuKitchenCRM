'use client';

import type { LeadDto, ProposalDto, ProposalFileDto, ProposalFileKind } from '@vastu/contracts';
import {
  ArrowLeft,
  Eye,
  FileSpreadsheet,
  FileText,
  Pencil,
  Play,
  Send,
  Upload,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
import { MediaViewer, type ViewerItem } from '@/components/common/media-viewer';
import { PageBody } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import {
  signProposalFileUpload,
  useAddProposalFile,
  useCreateProposal,
  useRemoveProposalFile,
  useRenameProposalFile,
  useUpdateProposal,
} from '@/lib/api/proposals';
import { formatINR, relativeAge } from '@/lib/format';
import { parseRupees } from '@/lib/hr';
import { uploadFileToTicket } from '@/lib/upload-file';
import { ProposalChipBadge } from './proposals-view';
import {
  QuotationEditor,
  emptyQuote,
  quoteFromProposal,
  quoteToBody,
  type QuoteForm,
} from './quotation-editor';
import { apiBlob } from '@/lib/api/client';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

const SHEETS = ['xls', 'xlsx', 'csv', 'ods'];
const DOCS = ['doc', 'docx', 'ppt', 'pptx', 'odt', 'txt', 'dwg', 'dxf', 'skp'];

/** The kind of a picked file, from its type and extension. */
export function fileKindOf(file: File): ProposalFileKind {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type.startsWith('image/')) return 'IMAGE';
  if (file.type.startsWith('video/')) return 'VIDEO';
  if (ext === 'pdf' || file.type === 'application/pdf') return 'PDF';
  if (DOCS.includes(ext) || SHEETS.includes(ext)) return 'DOC';
  return 'FILE';
}

/** "Kitchen_3D-view.final.png" → "Kitchen 3D view.final". */
const niceName = (file: File) =>
  file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 120) || 'File';

/** Starting a proposal for a lead: a title and, if known, the quoted amount. Files come next. */
export function NewFilesProposal({ lead }: { lead: LeadDto }) {
  const router = useRouter();
  const create = useCreateProposal();
  const [title, setTitle] = useState(`Design proposal for ${lead.name}`);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'upload' | 'build'>('upload');
  const [quote, setQuote] = useState<QuoteForm>(emptyQuote);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'build') {
      const q = quoteToBody(quote);
      if (!q.ok) return setError(q.error);
      return create.mutate(
        {
          leadId: lead.id,
          kind: 'FILES',
          title: title.trim() || 'Quotation',
          items: q.items,
          discount: q.discount,
          gstPercent: q.gstPercent,
        },
        {
          onSuccess: (p) => router.replace(`/proposals/${p.id}`),
          onError: (err) => setError(message(err)),
        },
      );
    }
    let quotedAmount: number | undefined;
    if (amount.trim()) {
      const parsed = parseRupees(amount);
      if (!parsed.ok) return setError(parsed.error);
      quotedAmount = parsed.value;
    }
    create.mutate(
      {
        leadId: lead.id,
        kind: 'FILES',
        title: title.trim() || 'Design proposal',
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(quotedAmount !== undefined ? { quotedAmount } : {}),
      },
      {
        onSuccess: (p) => router.replace(`/proposals/${p.id}`),
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <PageBody className={mode === 'build' ? 'max-w-3xl' : 'max-w-xl'}>
      <Link
        href={`/leads/${lead.id}`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
      >
        <ArrowLeft className="size-3.5" aria-hidden /> {lead.name}
      </Link>
      <form onSubmit={submit} className="bg-card shadow-card space-y-4 rounded-xl border p-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">New proposal</h1>
          <p className="text-muted-foreground text-sm">
            Send {lead.name} a quotation: upload one you already have, or build it here.
          </p>
        </div>
        <div
          className="grid grid-cols-2 gap-2"
          role="radiogroup"
          aria-label="How to create the proposal"
        >
          {(
            [
              ['upload', 'Upload quotation', 'Title, amount, files'],
              ['build', 'Quotation builder', 'Items, rates, GST, PDF'],
            ] as const
          ).map(([m, label, hint]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`rounded-lg border p-3 text-left text-sm ${mode === m ? 'border-primary bg-primary-soft' : 'hover:bg-secondary'}`}
            >
              <span className="block font-medium">{label}</span>
              <span className="text-muted-foreground text-xs">{hint}</span>
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fp-title">Title</Label>
          <Input
            id="fp-title"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        {mode === 'build' && (
          <QuotationEditor value={quote} onChange={setQuote} disabled={create.isPending} />
        )}
        {mode === 'upload' && (
          <div className="space-y-1.5">
            <Label htmlFor="fp-amount">Quoted amount (₹, optional)</Label>
            <Input
              id="fp-amount"
              inputMode="numeric"
              placeholder="e.g. 450000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Becomes the project’s order value when the lead is won.
            </p>
          </div>
        )}
        {error && <p className="text-danger text-sm">{error}</p>}
        <div className="flex justify-end">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending
              ? 'Creating…'
              : mode === 'build'
                ? 'Create quotation'
                : 'Create and add files'}
          </Button>
        </div>
      </form>
    </PageBody>
  );
}

/**
 * A proposal: its named files (add, rename, preview, remove — also after sending), the quoted
 * amount, and sending it on WhatsApp. The customer's link always shows the current files.
 */
export function FilesProposalScreen({
  proposal: p,
  onSend,
}: {
  proposal: ProposalDto;
  onSend: () => void;
}) {
  const add = useAddProposalFile(p.id);
  const remove = useRemoveProposalFile(p.id);
  const update = useUpdateProposal(p.id);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<ProposalFileDto | null>(null);
  const [editingAmount, setEditingAmount] = useState(false);
  const draft = p.status === 'DRAFT';

  async function upload(list: FileList | null) {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setUploading(files.length);
    let done = 0;
    for (const file of files) {
      try {
        const ticket = await signProposalFileUpload(p.id);
        const up = await uploadFileToTicket(ticket, file, () => {});
        const kind = fileKindOf(file);
        const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : undefined;
        await add.mutateAsync({
          name: niceName(file),
          kind,
          publicId: up.publicId,
          bytes: up.bytes,
          ...(ext && ext.length <= 20 ? { format: ext } : {}),
          resourceType: kind === 'VIDEO' ? 'video' : (up.resourceType ?? 'raw'),
        });
        done++;
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof Error ? e.message : 'upload failed'}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (done > 0) toast.success(`${done} file${done === 1 ? '' : 's'} added`);
  }

  const items: ViewerItem[] = p.files.map((f) => ({
    kind:
      f.kind === 'IMAGE'
        ? 'IMAGE'
        : f.kind === 'VIDEO'
          ? 'VIDEO'
          : f.kind === 'PDF' && f.previewUrl
            ? 'PDF'
            : 'FILE',
    url: f.url,
    previewUrl: f.previewUrl,
    downloadUrl: f.downloadUrl,
    fileName: f.name,
  }));

  return (
    <PageBody>
      <div>
        <Link
          href="/proposals"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Proposals
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{p.title}</h1>
            <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
              <span className="tabular">{p.number}</span>·
              <Link href={`/leads/${p.leadId}`} className="underline">
                {p.customer.name}
              </Link>
              <ProposalChipBadge p={p} />
              {p.firstSeenAt && (
                <span className="inline-flex items-center gap-1 text-xs">
                  <Eye className="size-3.5" aria-hidden /> seen {relativeAge(p.firstSeenAt)} ·{' '}
                  {p.seenCount}×
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.publicUrl && (
              <Button variant="outline" asChild>
                <a href={p.publicUrl} target="_blank" rel="noreferrer">
                  <Eye /> Customer view
                </a>
              </Button>
            )}
            <Button onClick={onSend} disabled={p.files.length === 0 && p.items.length === 0}>
              <Send /> {draft ? 'Send proposal' : 'Send again'}
            </Button>
          </div>
        </div>
      </div>

      {p.items.length > 0 && <QuotationCard p={p} draft={draft} />}

      {p.items.length === 0 && (
        <section className="bg-card shadow-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
          <div>
            <p className="text-muted-foreground text-xs">Quoted amount</p>
            <p className="tabular text-lg font-semibold">
              {p.quotedAmount === null ? 'Not given' : formatINR(p.quotedAmount)}
            </p>
            <p className="text-muted-foreground text-xs">
              Becomes the project’s order value when the lead is won.
            </p>
          </div>
          {draft && (
            <Button variant="outline" size="sm" onClick={() => setEditingAmount(true)}>
              <Pencil /> Change
            </Button>
          )}
        </section>
      )}

      <section className="bg-card shadow-card space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Files ({p.files.length})</h2>
            <p className="text-muted-foreground text-xs">
              The customer sees them in this order, with these names.
              {!draft && ' Changes show on the link already sent.'}
            </p>
          </div>
          <input
            ref={input}
            type="file"
            multiple
            className="sr-only"
            aria-label="Add files"
            accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.dwg,.dxf,.skp,.zip"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = '';
            }}
          />
          <Button onClick={() => input.current?.click()} disabled={uploading > 0}>
            <Upload /> {uploading > 0 ? `Uploading ${uploading}…` : 'Add files'}
          </Button>
        </div>

        {p.files.length === 0 ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="text-muted-foreground hover:border-primary hover:text-foreground flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm"
          >
            <Upload className="size-6" aria-hidden />
            Add design images, 3D views, videos, the quotation PDF…
          </button>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {p.files.map((f, i) => (
              <li key={f.id} className="group relative space-y-1.5">
                <button
                  type="button"
                  onClick={() => setOpen(i)}
                  className="bg-muted focus-visible:ring-ring relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border outline-none focus-visible:ring-2"
                  aria-label={`Open ${f.name}`}
                >
                  {f.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.thumbUrl} alt="" className="size-full object-cover" />
                  ) : SHEETS.includes(f.format ?? '') ? (
                    <FileSpreadsheet className="text-success size-8" aria-hidden />
                  ) : (
                    <FileText className="text-muted-foreground size-8" aria-hidden />
                  )}
                  {f.kind === 'VIDEO' && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                      <Play className="size-8 fill-white text-white" aria-hidden />
                    </span>
                  )}
                  <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white uppercase">
                    {f.format ?? f.kind.toLowerCase()}
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium" title={f.name}>
                    {f.name}
                  </p>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Rename ${f.name}`}
                    onClick={() => setRenaming(f)}
                  >
                    <Pencil />
                  </Button>
                  <ConfirmButton
                    title={`Remove ${f.name}?`}
                    description="It is deleted for everyone, including from the link already sent."
                    onConfirm={() =>
                      remove.mutate(f.id, {
                        onSuccess: () => toast.success('File removed'),
                        onError: (e) => toast.error(message(e)),
                      })
                    }
                  >
                    <Button size="icon-xs" variant="ghost" aria-label={`Remove ${f.name}`}>
                      <X />
                    </Button>
                  </ConfirmButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open !== null && (
        <MediaViewer
          items={items}
          index={open}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onRemove={() => {
            const f = p.files[open];
            if (f)
              remove.mutate(f.id, {
                onSuccess: () => toast.success('File removed'),
                onError: (e) => toast.error(message(e)),
              });
            setOpen(null);
          }}
        />
      )}
      {renaming && (
        <RenameDialog proposalId={p.id} file={renaming} onClose={() => setRenaming(null)} />
      )}
      {editingAmount && (
        <AmountDialog
          current={p.quotedAmount}
          pending={update.isPending}
          onSave={(quotedAmount) =>
            update.mutate(
              { quotedAmount },
              {
                onSuccess: () => {
                  toast.success('Quoted amount saved');
                  setEditingAmount(false);
                },
                onError: (e) => toast.error(message(e)),
              },
            )
          }
          onClose={() => setEditingAmount(false)}
        />
      )}
    </PageBody>
  );
}

function RenameDialog({
  proposalId,
  file,
  onClose,
}: {
  proposalId: string;
  file: ProposalFileDto;
  onClose: () => void;
}) {
  const rename = useRenameProposalFile(proposalId);
  const [name, setName] = useState(file.name);
  return (
    <Dialog open onOpenChange={(o) => !o && !rename.isPending && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            rename.mutate(
              { fileId: file.id, name: name.trim() },
              {
                onSuccess: () => onClose(),
                onError: (err) => toast.error(message(err)),
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename file</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Name the customer sees"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={rename.isPending || !name.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AmountDialog({
  current,
  pending,
  onSave,
  onClose,
}: {
  current: number | null;
  pending: boolean;
  onSave: (v: number | null) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(current === null ? '' : String(current));
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!value.trim()) return onSave(null);
            const parsed = parseRupees(value);
            if (!parsed.ok) return setError(parsed.error);
            onSave(parsed.value);
          }}
        >
          <DialogHeader>
            <DialogTitle>Quoted amount</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Quoted amount in rupees"
            inputMode="numeric"
            placeholder="Leave empty for none"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {error && <p className="text-danger text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A built quotation: its items and totals, the branded PDF, and (on a draft) editing. */
function QuotationCard({ p, draft }: { p: ProposalDto; draft: boolean }) {
  const update = useUpdateProposal(p.id);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<QuoteForm>(() => quoteFromProposal(p));
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  async function openPdf() {
    setPdfBusy(true);
    try {
      const blob = await apiBlob(`/proposals/${p.id}/quotation.pdf`);
      window.open(URL.createObjectURL(blob), '_blank', 'noopener');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setPdfBusy(false);
    }
  }

  function save() {
    const q = quoteToBody(form);
    if (!q.ok) return setError(q.error);
    setError(null);
    update.mutate(
      { items: q.items, discount: q.discount, gstPercent: q.gstPercent },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success('Quotation saved');
        },
        onError: (e) => setError(message(e)),
      },
    );
  }

  return (
    <section className="bg-card shadow-card space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Quotation</h2>
          <p className="text-muted-foreground text-xs">
            The grand total is the quoted amount and becomes the project’s order value when the lead
            is won.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void openPdf()} disabled={pdfBusy}>
            <FileText /> {pdfBusy ? 'Preparing…' : 'Preview PDF'}
          </Button>
          {draft && !editing && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setForm(quoteFromProposal(p));
                setEditing(true);
              }}
            >
              <Pencil /> Edit
            </Button>
          )}
        </div>
      </div>

      {editing ? (
        <>
          <QuotationEditor value={form} onChange={setForm} disabled={update.isPending} />
          {error && <p className="text-danger text-sm">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(false)} disabled={update.isPending}>
              Cancel
            </Button>
            <Button onClick={save} disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save quotation'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-left text-xs">
              <tr>
                <th className="py-1 font-normal">Item</th>
                <th className="py-1 font-normal">Qty</th>
                <th className="py-1 text-right font-normal">Rate</th>
                <th className="py-1 text-right font-normal">Amount</th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((i, idx) => (
                <tr key={idx} className="border-t">
                  <td className="py-1.5">{i.title}</td>
                  <td className="tabular py-1.5">
                    {i.quantity} {i.unit}
                  </td>
                  <td className="tabular py-1.5 text-right">{formatINR(i.unitPrice)}</td>
                  <td className="tabular py-1.5 text-right">{formatINR(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular">{formatINR(p.subtotal)}</dd>
            </div>
            {p.discount > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="tabular">− {formatINR(p.discount)}</dd>
              </div>
            )}
            {p.gstPercent > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">GST ({p.gstPercent}%)</dt>
                <dd className="tabular">{formatINR(p.taxAmount)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t pt-1.5 text-base font-semibold">
              <dt>Grand total</dt>
              <dd className="tabular text-primary">{formatINR(p.total)}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
