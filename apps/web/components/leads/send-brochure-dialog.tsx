'use client';

import {
  formatInternationalPhone,
  phoneSchema,
  type LeadDto,
  type ProposalDto,
  type SendProposalWhatsappBodyDto,
  type SendProposalWhatsappResponseDto,
  type WhatsappTemplateDto,
} from '@vastu/contracts';
import { BookOpen, Check, ChevronDown, FileText, ImagePlus, Send, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import { api, ApiError } from '@/lib/api/client';
import { signProposalFileUpload, useCreateProposal } from '@/lib/api/proposals';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
import { fileKindOf } from '@/components/proposals/files-proposal';
import { uploadFileToTicket } from '@/lib/upload-file';
import { isBrochureTemplate, renderTemplatePreview, slotLabel } from '@/lib/whatsapp-template';
import { useQueryClient } from '@tanstack/react-query';

const MAX_PHOTOS = 10;
const MAX_BYTES = 10 * 1024 * 1024;

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface Photo {
  key: string;
  file: File;
  /** Object URL for images; null for a PDF. */
  preview: string | null;
}

/**
 * "Send brochure on WhatsApp": pick an approved WhatsApp template (the brochure), optionally add
 * your own photos, and send. The photos become a gallery page; the template's button opens it, and
 * the first photo can replace the template's cover image. The lead moves to Brochure sent.
 */
export function SendBrochureDialog({
  lead,
  open,
  onOpenChange,
}: {
  lead: LeadDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const templates = useWhatsappTemplates(open);
  const create = useCreateProposal();
  const qc = useQueryClient();
  const firstName = lead.name.split(/\s+/)[0] ?? lead.name;

  const [templateId, setTemplateId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState(lead.phone);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const requestId = useRef(newRequestId());
  const picker = useRef<HTMLInputElement>(null);

  // Brochure templates are the ones named brochure_…; every other template is an ordinary message.
  const brochures = useMemo(
    () => (templates.data ?? []).filter(isBrochureTemplate),
    [templates.data],
  );
  const template: WhatsappTemplateDto | null =
    (templates.data ?? []).find((t) => t.id === templateId) ?? null;

  const fillable = (template?.variables ?? []).filter((v) => !v.id.startsWith('button.'));
  const buttonSlots = (template?.variables ?? []).filter((v) => v.id.startsWith('button.'));
  const effective = (id: string) => (values[id] ?? (id === 'body.1' ? firstName : '')).trim();
  // {{1}} is the customer's first name; only other slots are asked for.
  const extra = fillable.filter((v) => v.id !== 'body.1');
  const missing = fillable.filter((v) => !effective(v.id));
  const parsedPhone = phoneSchema.safeParse(phone);
  // Only a template with an image header has a cover; the first photo fills it.
  const hasCover = template?.headerMedia?.format === 'IMAGE';
  const firstImage = photos.find((p) => p.preview);
  const canSend =
    !!template &&
    missing.length === 0 &&
    photos.length > 0 &&
    parsedPhone.success &&
    !busy &&
    !sentTo;

  function pick(t: WhatsappTemplateDto) {
    setTemplateId(t.id);
    setValues({});
    setError(null);
    requestId.current = newRequestId();
  }

  function addPhotos(list: FileList | null) {
    const room = MAX_PHOTOS - photos.length;
    const chosen = [...(list ?? [])].filter((f) => {
      const k = fileKindOf(f);
      return k === 'IMAGE' || k === 'PDF';
    });
    if (chosen.length < (list?.length ?? 0))
      toast.error('Only JPG, PNG and PDF files can be added.');
    if (chosen.some((f) => f.size > MAX_BYTES)) toast.error('Files must be 10 MB or smaller.');
    const ok = chosen.filter((f) => f.size <= MAX_BYTES).slice(0, room);
    setPhotos((p) => [
      ...p,
      ...ok.map((file) => ({
        key: newRequestId(),
        file,
        preview: fileKindOf(file) === 'IMAGE' ? URL.createObjectURL(file) : null,
      })),
    ]);
  }

  function removePhoto(key: string) {
    setPhotos((p) => p.filter((x) => x.key !== key));
  }

  function reset() {
    photos.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
    setPhotos([]);
    setTemplateId(null);
    setValues({});
    setMessage('');
    setError(null);
    setSentTo(null);
    setStage('');
    setPhone(lead.phone);
    requestId.current = newRequestId();
  }

  function close(next: boolean) {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function send() {
    if (!template || !parsedPhone.success) return;
    setBusy(true);
    setError(null);
    try {
      setStage('Creating brochure…');
      let proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        title: template.name.replace(/[_-]+/g, ' '),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(message.trim() ? { notes: message.trim() } : {}),
      });
      let n = 0;
      for (const photo of photos) {
        n += 1;
        setStage(`Uploading file ${n} of ${photos.length}…`);
        const ticket = await signProposalFileUpload(proposal.id);
        const up = await uploadFileToTicket(ticket, photo.file, () => {});
        const kind = fileKindOf(photo.file);
        const ext = photo.file.name.includes('.')
          ? photo.file.name.split('.').pop()!.toLowerCase()
          : undefined;
        proposal = await api<ProposalDto>(`/proposals/${proposal.id}/files`, {
          method: 'POST',
          body: {
            name:
              photo.file.name
                .replace(/\.[^.]+$/, '')
                .replace(/[_-]+/g, ' ')
                .slice(0, 120) || 'Photo',
            kind,
            publicId: up.publicId,
            bytes: up.bytes,
            ...(ext && ext.length <= 20 ? { format: ext } : {}),
            resourceType: up.resourceType ?? (kind === 'IMAGE' ? 'image' : 'raw'),
          },
        });
      }

      const variables: Record<string, string> = {};
      for (const v of fillable) variables[v.id] = effective(v.id);
      for (const v of buttonSlots) variables[v.id] = '';
      const cover = hasCover ? proposal.files.find((f) => f.kind === 'IMAGE')?.url : undefined;
      const body: SendProposalWhatsappBodyDto = {
        phone: parsedPhone.data,
        requestId: requestId.current,
        template: { id: template.id, variables, ...(cover ? { headerMediaLink: cover } : {}) },
      };
      setStage('Sending on WhatsApp…');
      const res = await api<SendProposalWhatsappResponseDto>(
        `/proposals/${proposal.id}/send-whatsapp`,
        { method: 'POST', body },
      );
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      if (res.delivery === 'not_configured') {
        setError(
          'Sending from here is not set up yet, so nothing was sent. Share the link yourself: ' +
            res.publicUrl,
        );
      } else {
        setSentTo(res.sentTo);
        toast.success('Brochure sent');
      }
    } catch (e) {
      requestId.current = newRequestId();
      setError(
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Please try again.',
      );
    } finally {
      setBusy(false);
      setStage('');
    }
  }

  const preview = template
    ? renderTemplatePreview(template, { 'body.1': firstName, ...values })
    : '';

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Send brochure</DialogTitle>
          <DialogDescription>To {lead.name} on WhatsApp</DialogDescription>
        </DialogHeader>

        {sentTo ? (
          <div className="space-y-3 py-6 text-center">
            <Check className="text-success mx-auto size-8" aria-hidden />
            <p className="font-medium">Sent to {formatInternationalPhone(sentTo)}</p>
            <p className="text-muted-foreground text-sm">
              The lead is now “Brochure sent”. You will see here when they open it.
            </p>
            <Button onClick={() => close(false)}>Done</Button>
          </div>
        ) : (
          <div className="space-y-6">
            <section className="space-y-2.5">
              <StepTitle n={1}>Choose a brochure</StepTitle>
              {templates.isLoading ? (
                <p className="text-muted-foreground text-sm">Loading…</p>
              ) : templates.error ? (
                <p role="alert" className="text-destructive text-sm">
                  Brochures could not be loaded. Check the WhatsApp connection.
                </p>
              ) : brochures.length === 0 ? (
                <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-sm">
                  <BookOpen className="size-6" aria-hidden />
                  <p className="text-foreground font-medium">No brochure templates yet</p>
                  <p className="max-w-xs text-xs">
                    In WA AGENT, create and get approved a template whose name starts with{' '}
                    <code className="bg-secondary rounded px-1">brochure_</code>.
                  </p>
                </div>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {brochures.map((t) => {
                    const on = t.id === templateId;
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => pick(t)}
                          aria-pressed={on}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                            on ? 'border-primary bg-primary-soft' : 'hover:bg-secondary'
                          }`}
                        >
                          <span className="min-w-0 flex-1 text-sm font-medium capitalize">
                            {t.name.replace(/^brochure[_-]?/, '').replace(/[_-]+/g, ' ') || t.name}
                          </span>
                          <span
                            className={`grid size-5 shrink-0 place-items-center rounded-full border ${
                              on ? 'bg-primary border-primary text-primary-foreground' : ''
                            }`}
                          >
                            {on && <Check className="size-3" aria-hidden />}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {extra.length > 0 && (
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  {extra.map((v) => (
                    <div key={v.id} className="space-y-1">
                      <Label htmlFor={`bro-${v.id}`}>{slotLabel(v.id, template!.name)}</Label>
                      <Input
                        id={`bro-${v.id}`}
                        value={values[v.id] ?? ''}
                        onChange={(e) => setValues((x) => ({ ...x, [v.id]: e.target.value }))}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2.5">
              <StepTitle n={2}>Add photos or a PDF</StepTitle>
              <button
                type="button"
                onClick={() => picker.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addPhotos(e.dataTransfer.files);
                }}
                disabled={photos.length >= MAX_PHOTOS}
                className="text-muted-foreground hover:bg-secondary flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-6 text-sm"
              >
                <ImagePlus className="size-5" aria-hidden />
                <span className="text-foreground font-medium">Drop files or browse</span>
                <span className="text-xs">JPG, PNG or PDF · up to 10 MB each</span>
              </button>
              <input
                ref={picker}
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                multiple
                hidden
                onChange={(e) => {
                  addPhotos(e.target.files);
                  e.target.value = '';
                }}
              />
              {photos.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {photos.map((p) => (
                    <li
                      key={p.key}
                      className="relative size-16 overflow-hidden rounded-lg border"
                      title={p.file.name}
                    >
                      {p.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.preview} alt="" className="size-full object-cover" />
                      ) : (
                        <span className="text-muted-foreground flex size-full flex-col items-center justify-center gap-0.5 text-[0.625rem]">
                          <FileText className="size-5" aria-hidden />
                          PDF
                        </span>
                      )}
                      {p === firstImage && hasCover && (
                        <span className="bg-primary text-primary-foreground absolute bottom-0 left-0 rounded-tr px-1 text-[0.625rem]">
                          Cover
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${p.file.name}`}
                        onClick={() => removePhoto(p.key)}
                        className="absolute top-0.5 right-0.5 rounded-full bg-black/60 p-0.5 text-white"
                      >
                        <X className="size-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Textarea
                rows={2}
                maxLength={500}
                placeholder="Add a short message for the page (optional)"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </section>

            <section className="space-y-2.5">
              <StepTitle n={3}>Send to</StepTitle>
              <PhoneInput id="bro-phone" value={phone} onChange={setPhone} />
              {template && (
                <details className="group text-sm">
                  <summary className="text-muted-foreground hover:text-foreground flex cursor-pointer list-none items-center gap-1 text-xs">
                    <ChevronDown
                      className="size-3.5 transition group-open:rotate-180"
                      aria-hidden
                    />
                    Preview the message
                  </summary>
                  <div className="mt-2 rounded-2xl bg-[#e5ddd5] p-3">
                    <div className="space-y-2 rounded-lg bg-[#d9fdd3] p-2 shadow-sm">
                      {hasCover && firstImage?.preview && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={firstImage.preview}
                          alt=""
                          className="aspect-video w-full rounded object-cover"
                        />
                      )}
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{preview}</p>
                    </div>
                  </div>
                </details>
              )}
            </section>

            {error && (
              <p role="alert" className="text-destructive text-sm break-words">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                {!template
                  ? 'Choose a brochure.'
                  : photos.length === 0
                    ? 'Add at least one photo or PDF.'
                    : ''}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={() => void send()} disabled={!canSend}>
                  <Send /> {busy ? stage || 'Sending…' : 'Send brochure'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold">
      <span className="bg-primary/10 text-primary grid size-5 place-items-center rounded-full text-[0.6875rem]">
        {n}
      </span>
      {children}
    </h3>
  );
}
