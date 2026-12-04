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
import { Check, ImagePlus, Search, Send, X } from 'lucide-react';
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
import { Label } from '@/components/ui/label';
import { PhoneInput } from '@/components/ui/phone-input';
import { api, ApiError } from '@/lib/api/client';
import { signProposalFileUpload, useCreateProposal } from '@/lib/api/proposals';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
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
  preview: string;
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

  const [query, setQuery] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [coverFromPhoto, setCoverFromPhoto] = useState(true);
  const [phone, setPhone] = useState(lead.phone);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const requestId = useRef(newRequestId());
  const picker = useRef<HTMLInputElement>(null);

  // A brochure template has a picture in its header; the rest are ordinary messages.
  const brochures = useMemo(
    () =>
      (templates.data ?? [])
        .filter(isBrochureTemplate)
        .filter((t) => `${t.name} ${t.bodyText ?? ''}`.toLowerCase().includes(query.toLowerCase())),
    [templates.data, query],
  );
  const template: WhatsappTemplateDto | null =
    (templates.data ?? []).find((t) => t.id === templateId) ?? null;

  const fillable = (template?.variables ?? []).filter((v) => !v.id.startsWith('button.'));
  const buttonSlots = (template?.variables ?? []).filter((v) => v.id.startsWith('button.'));
  const effective = (id: string) => (values[id] ?? (id === 'body.1' ? firstName : '')).trim();
  const missing = fillable.filter((v) => !effective(v.id));
  const parsedPhone = phoneSchema.safeParse(phone);
  const needsCover = !!template?.headerMedia && !template.headerMedia.hasStoredFile;
  const coverOk = !needsCover || (coverFromPhoto && photos.length > 0);
  const canSend =
    !!template && missing.length === 0 && parsedPhone.success && coverOk && !busy && !sentTo;

  function pick(t: WhatsappTemplateDto) {
    setTemplateId(t.id);
    setValues({});
    setError(null);
    requestId.current = newRequestId();
  }

  function addPhotos(list: FileList | null) {
    const room = MAX_PHOTOS - photos.length;
    const chosen = [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
    const tooBig = chosen.filter((f) => f.size > MAX_BYTES);
    if (tooBig.length > 0) toast.error('Photos must be 10 MB or smaller.');
    const ok = chosen.filter((f) => f.size <= MAX_BYTES).slice(0, room);
    setPhotos((p) => [
      ...p,
      ...ok.map((file) => ({ key: newRequestId(), file, preview: URL.createObjectURL(file) })),
    ]);
  }

  function removePhoto(key: string) {
    setPhotos((p) => p.filter((x) => x.key !== key));
  }

  function reset() {
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    setPhotos([]);
    setTemplateId(null);
    setValues({});
    setQuery('');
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
      });
      let n = 0;
      for (const photo of photos) {
        n += 1;
        setStage(`Uploading photo ${n} of ${photos.length}…`);
        const ticket = await signProposalFileUpload(proposal.id);
        const up = await uploadFileToTicket(ticket, photo.file, () => {});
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
            kind: 'IMAGE',
            publicId: up.publicId,
            bytes: up.bytes,
            ...(ext && ext.length <= 20 ? { format: ext } : {}),
            resourceType: up.resourceType ?? 'image',
          },
        });
      }

      const variables: Record<string, string> = {};
      for (const v of fillable) variables[v.id] = effective(v.id);
      for (const v of buttonSlots) variables[v.id] = '';
      const cover = coverFromPhoto ? proposal.files[0]?.url : undefined;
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Send brochure on WhatsApp</DialogTitle>
          <DialogDescription>
            Choose a WhatsApp-approved brochure and send it to {lead.name}. Add your own photos to
            show a gallery.
          </DialogDescription>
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
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Brochure templates</Label>
                  <div className="relative w-48">
                    <Search
                      className="text-muted-foreground absolute top-2.5 left-2 size-4"
                      aria-hidden
                    />
                    <Input
                      className="pl-8"
                      placeholder="Search…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                </div>
                {templates.isLoading ? (
                  <p className="text-muted-foreground text-sm">Loading templates…</p>
                ) : templates.error ? (
                  <p role="alert" className="text-destructive text-sm">
                    Templates could not be loaded. Check the WhatsApp connection.
                  </p>
                ) : brochures.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    No approved brochure templates yet. In WA AGENT, create a template named{' '}
                    <code>brochure_…</code> with an image header and get it approved.
                  </p>
                ) : (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {brochures.map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => pick(t)}
                          aria-pressed={t.id === templateId}
                          className={`w-full rounded-lg border p-3 text-left text-sm transition ${
                            t.id === templateId
                              ? 'border-primary bg-primary-soft'
                              : 'hover:bg-secondary'
                          }`}
                        >
                          <span className="block font-medium">{t.name.replace(/[_-]+/g, ' ')}</span>
                          <span className="text-muted-foreground mt-1 line-clamp-3 block text-xs">
                            {t.bodyText ?? 'Approved WhatsApp template'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {template && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {fillable.map((v) => (
                      <div key={v.id} className="space-y-1">
                        <Label htmlFor={`bro-${v.id}`}>{slotLabel(v.id, template.name)}</Label>
                        <Input
                          id={`bro-${v.id}`}
                          value={values[v.id] ?? (v.id === 'body.1' ? firstName : '')}
                          onChange={(e) => setValues((s) => ({ ...s, [v.id]: e.target.value }))}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>
                        Photos {photos.length}/{MAX_PHOTOS}
                      </Label>
                      <span className="text-muted-foreground text-xs">
                        JPG or PNG, up to 10 MB each. Optional
                        {needsCover ? ' — a cover photo is required for this template' : ''}.
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                      {photos.map((p, i) => (
                        <div
                          key={p.key}
                          className="relative aspect-square overflow-hidden rounded-md border"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.preview} alt="" className="size-full object-cover" />
                          {i === 0 && coverFromPhoto && (
                            <span className="bg-primary text-primary-foreground absolute bottom-0 left-0 rounded-tr px-1 text-[10px]">
                              Cover
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label="Remove photo"
                            onClick={() => removePhoto(p.key)}
                            className="absolute top-1 right-1 rounded-full bg-black/60 p-0.5 text-white"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                      {photos.length < MAX_PHOTOS && (
                        <button
                          type="button"
                          onClick={() => picker.current?.click()}
                          className="text-muted-foreground hover:bg-secondary flex aspect-square flex-col items-center justify-center rounded-md border border-dashed text-xs"
                        >
                          <ImagePlus className="size-5" aria-hidden />
                          Add photos
                        </button>
                      )}
                    </div>
                    <input
                      ref={picker}
                      type="file"
                      accept="image/jpeg,image/png"
                      multiple
                      hidden
                      onChange={(e) => {
                        addPhotos(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    {photos.length > 0 && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={coverFromPhoto}
                          onChange={(e) => setCoverFromPhoto(e.target.checked)}
                        />
                        Use the first photo as the message’s cover image
                      </label>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="bro-phone">Send to</Label>
                    <PhoneInput id="bro-phone" value={phone} onChange={setPhone} />
                  </div>
                </>
              )}

              {error && (
                <p role="alert" className="text-destructive text-sm break-words">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={() => void send()} disabled={!canSend}>
                  <Send /> {busy ? stage || 'Sending…' : 'Send brochure'}
                </Button>
              </div>
            </div>

            <aside className="space-y-2" aria-label="WhatsApp preview">
              <p className="text-muted-foreground text-xs">How it looks for the customer</p>
              <div className="rounded-2xl bg-[#e5ddd5] p-3">
                <div className="space-y-2 rounded-lg bg-[#d9fdd3] p-2 text-sm shadow-sm">
                  {template ? (
                    <>
                      {photos[0] && coverFromPhoto && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photos[0].preview}
                          alt=""
                          className="aspect-video w-full rounded object-cover"
                        />
                      )}
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{preview}</p>
                      <p className="bg-white/70 rounded py-1.5 text-center text-xs font-medium text-[#027eb5]">
                        View brochure
                      </p>
                    </>
                  ) : (
                    <p className="text-muted-foreground text-xs">Pick a template to preview it.</p>
                  )}
                </div>
              </div>
              {photos.length > 1 && (
                <p className="text-muted-foreground text-xs">
                  The button opens a gallery with all {photos.length} photos.
                </p>
              )}
            </aside>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
