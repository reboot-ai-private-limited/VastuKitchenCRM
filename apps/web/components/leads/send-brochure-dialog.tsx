'use client';

import {
  TRACKED_BROCHURE_KEY,
  supportsTrackedBrochure,
  brochureLinkFields,
  prepareBrochureLinks,
  readBrochureLinks,
  type BrochureLinks,
} from '@vastu/contracts';
import { useAuth } from '@/lib/auth';
import {
  brochureWhatsappUrl,
  type SendProposalResponseDto,
  formatInternationalPhone,
  phoneSchema,
  type LeadDto,
  type ProposalDto,
  type SendProposalWhatsappBodyDto,
  type SendProposalWhatsappResponseDto,
  type WhatsappTemplateDto,
} from '@vastu/contracts';
import { ArrowLeft, BookOpen, Check, FileText, ImagePlus, Search, Send, X } from 'lucide-react';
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
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { isBrochureTemplate, slotLabel } from '@/lib/whatsapp-template';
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
  const [share, setShare] = useState<{ url: string; whatsapp: string } | null>(null);
  const tracked = templateId === 'tracked-link';
  const custom = tracked || templateId === 'custom-link';
  const [selected, setSelected] = useState('');
  const eligible = (templates.data ?? []).filter(supportsTrackedBrochure);
  const approved =
    eligible.find((t) => t.id === selected) ?? (eligible.length === 1 ? eligible[0] : null);
  const [heading, setHeading] = useState('');
  const [message, setMessage] = useState('');
  const { user } = useAuth();
  const [links, setLinks] = useState<BrochureLinks>({});
  const [linkStatus, setLinkStatus] = useState('');
  const { notes, saved, error: linkError } = prepareBrochureLinks(message, custom ? links : {});
  async function reuseLinks(save: boolean) {
    if (!user || (save && linkError)) return;
    const key = 'brochure-links:' + user.id;
    try {
      if (save) {
        localStorage.setItem(key, JSON.stringify(saved));
        setLinkStatus(
          Object.keys(saved).length ? 'Links saved on this device.' : 'Saved links cleared.',
        );
      } else {
        const stored = readBrochureLinks(localStorage.getItem(key));
        if (Object.keys(stored).length) {
          setLinks(stored);
          setLinkStatus('Saved links added.');
        } else setLinkStatus('No saved links on this device.');
      }
    } catch {
      setLinkStatus('Could not access saved links on this device.');
    }
  }
  const [query, setQuery] = useState('');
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
  const template: WhatsappTemplateDto | null = tracked
    ? (approved ?? null)
    : ((templates.data ?? []).find((t) => t.id === templateId) ?? null);

  const fillable = (template?.variables ?? []).filter((v) => !v.id.startsWith('button.'));
  const buttonSlots = (template?.variables ?? []).filter((v) => v.id.startsWith('button.'));
  const effective = (id: string) => (values[id] ?? (id === 'body.1' ? firstName : '')).trim();
  // {{1}} starts as the lead's first name but can be changed (e.g. "Mr Sen"); every slot is editable.
  const extra = fillable;
  const missing = fillable.filter((v) => !effective(v.id));
  const parsedPhone = phoneSchema.safeParse(phone);
  // Only a template with an image header has a cover; the first photo fills it.
  const hasCover = template?.headerMedia?.format === 'IMAGE';
  const firstImage = photos.find((p) => p.preview);
  const canSend =
    (custom
      ? !linkError && !!heading.trim() && (!tracked || (!!template && !!firstImage))
      : !!template) &&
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
    setHeading('');
    setLinks({});
    setLinkStatus('');
    setShare(null);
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
    if (!canSend || !parsedPhone.success) return;
    setBusy(true);
    setError(null);
    try {
      setStage('Creating brochure…');
      let proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        ...(tracked ? { templateKey: TRACKED_BROCHURE_KEY } : {}),
        title: template && !tracked ? template.name.replace(/[_-]+/g, ' ') : heading.trim(),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(notes ? { notes } : {}),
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

      if (!template) {
        setStage('Creating link…');
        const result = await api<SendProposalResponseDto>(`/proposals/${proposal.id}/send`, {
          method: 'POST',
        });
        setShare({
          url: result.publicUrl,
          whatsapp: brochureWhatsappUrl(
            parsedPhone.data,
            lead.name,
            proposal.title,
            result.publicUrl,
            proposal.createdBy?.name,
          ),
        });
        void qc.invalidateQueries({ queryKey: ['proposals'] });
        void qc.invalidateQueries({ queryKey: ['leads'] });
        return;
      }
      const variables: Record<string, string> = {};
      for (const v of fillable) variables[v.id] = effective(v.id);
      for (const v of buttonSlots) variables[v.id] = '';
      const cover = hasCover ? proposal.files.find((f) => f.kind === 'IMAGE')?.url : undefined;
      if (tracked && !cover) throw new Error('A cover image is required for WhatsApp.');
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

  const previewValues = { 'body.1': firstName, ...values };
  const title = (t: WhatsappTemplateDto) =>
    t.name.replace(/^brochure[_-]?/, '').replace(/[_-]+/g, ' ') || t.name;
  const shown = brochures.filter((t) =>
    title(t).toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Send brochure on WhatsApp</DialogTitle>
          <DialogDescription>
            {tracked
              ? 'WhatsApp sends one cover photo, approved text and a tracked button. All other content opens on the brochure page.'
              : custom
                ? 'Creating a link marks the brochure sent in CRM. Send it yourself in WhatsApp.'
                : template
                  ? `To ${lead.name}. The preview shows exactly what they will get.`
                  : `Choose a WhatsApp-approved brochure to send to ${lead.name}.`}
          </DialogDescription>
        </DialogHeader>

        {share ? (
          <div className="space-y-3">
            <p>Link ready. Finish sending in WhatsApp.</p>
            <p className="select-all break-all text-sm">{share.url}</p>
            <Button asChild>
              <a target="_blank" rel="noreferrer" href={share.whatsapp}>
                Open WhatsApp
              </a>
            </Button>
          </div>
        ) : sentTo ? (
          <div className="space-y-3 py-6 text-center">
            <Check className="text-success mx-auto size-8" aria-hidden />
            <p className="font-medium">Sent to {formatInternationalPhone(sentTo)}</p>
            <p className="text-muted-foreground text-sm">
              The lead is now “Brochure sent”. You will see here when they open it.
            </p>
            <Button onClick={() => close(false)}>Done</Button>
          </div>
        ) : !template && !custom ? (
          <section className="space-y-4">
            <Button
              onClick={() => {
                setError(null);
                setTemplateId('custom-link');
              }}
            >
              Create custom brochure link
            </Button>
            <Button
              className="ml-2"
              variant="outline"
              onClick={() => {
                setTemplateId('tracked-link');
                setSelected('');
                setValues({});
                setError(null);
                requestId.current = newRequestId();
              }}
            >
              Tracked brochure
            </Button>
            <div className="relative max-w-sm">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-2.5 left-3 size-4"
                aria-hidden
              />
              <Input
                className="pl-9"
                placeholder="Search brochures…"
                aria-label="Search brochures"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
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
            ) : shown.length === 0 ? (
              <p className="text-muted-foreground text-sm">No brochure matches “{query}”.</p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((t) => (
                  <li key={t.id} className="flex flex-col gap-2.5 rounded-2xl border p-3">
                    <TemplatePreview
                      template={t}
                      values={{ 'body.1': firstName }}
                      className="flex-1"
                    />
                    <p className="text-sm font-semibold capitalize">{title(t)}</p>
                    <Button onClick={() => pick(t)}>Select</Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="min-w-0 space-y-6">
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <StepTitle n={1}>
                    <span className="capitalize">
                      {template ? title(template) : 'Custom brochure'}
                    </span>
                  </StepTitle>
                  <Button variant="ghost" size="sm" onClick={() => setTemplateId(null)}>
                    <ArrowLeft /> Change
                  </Button>
                </div>
                {tracked && (
                  <>
                    <Label htmlFor="tracked-template">WhatsApp image and link template</Label>
                    <select
                      id="tracked-template"
                      className="bg-background w-full rounded-md border px-3 py-2 text-sm"
                      disabled={busy}
                      value={template?.id ?? ''}
                      onChange={(e) => {
                        setSelected(e.target.value);
                        setValues({});
                      }}
                    >
                      <option value="">Choose approved template</option>
                      {eligible.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {t.language}
                        </option>
                      ))}
                    </select>
                    {!eligible.length && (
                      <p role="status" className="text-sm">
                        {templates.isLoading
                          ? 'Loading templates…'
                          : 'No compatible template available. Check WhatsApp access and the approved image template’s CRM link button.'}
                      </p>
                    )}
                    {!firstImage && (
                      <p className="text-muted-foreground text-xs">
                        Add a photo for the WhatsApp cover.
                      </p>
                    )}
                  </>
                )}
                {custom && (
                  <Input
                    aria-label="Brochure title"
                    placeholder="Brochure title, e.g. Modular Kitchen"
                    value={heading}
                    maxLength={200}
                    onChange={(e) => setHeading(e.target.value)}
                  />
                )}
                {extra.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {extra.map((v) => (
                      <div key={v.id} className="space-y-1">
                        <Label htmlFor={`bro-${v.id}`}>
                          {v.id === 'body.1'
                            ? 'Name in the message'
                            : slotLabel(v.id, template?.name ?? '')}
                        </Label>
                        <Input
                          id={`bro-${v.id}`}
                          value={values[v.id] ?? (v.id === 'body.1' ? firstName : '')}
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
                  maxLength={2000}
                  placeholder="Add text and paste https:// links to YouTube, your website or social pages"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                {custom && (
                  <fieldset className="space-y-3" disabled={busy}>
                    <legend className="text-sm font-medium">
                      Website and social links (optional)
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {brochureLinkFields.map((field) => (
                        <label key={field} className="space-y-1 text-sm">
                          {field}
                          <Input
                            inputMode="url"
                            autoCapitalize="none"
                            placeholder="https://"
                            value={links[field] ?? ''}
                            onChange={(e) => {
                              setLinks({ ...links, [field]: e.target.value });
                              setLinkStatus('');
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!!linkError}
                        onClick={() => void reuseLinks(true)}
                      >
                        {Object.keys(saved).length || linkError
                          ? 'Save links'
                          : 'Clear saved links'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void reuseLinks(false)}
                      >
                        Use saved links
                      </Button>
                    </div>
                    <p
                      role="status"
                      className={
                        linkError ? 'text-destructive text-sm' : 'text-muted-foreground text-xs'
                      }
                    >
                      {linkError || linkStatus || 'Saved for your account in this browser only.'}
                    </p>
                  </fieldset>
                )}
              </section>

              <section className="space-y-2.5">
                <StepTitle n={3}>Send to</StepTitle>
                <PhoneInput id="bro-phone" value={phone} onChange={setPhone} />
              </section>

              {error && (
                <p role="alert" className="text-destructive text-sm break-words">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs">
                  {photos.length === 0 ? 'Add at least one photo or PDF.' : ''}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                    Cancel
                  </Button>
                  <Button onClick={() => void send()} disabled={!canSend}>
                    <Send />{' '}
                    {busy
                      ? stage || 'Sending…'
                      : tracked
                        ? 'Send on WhatsApp'
                        : custom
                          ? 'Create link'
                          : 'Send brochure'}
                  </Button>
                </div>
              </div>
            </div>

            <aside className="min-w-0 space-y-2 self-start md:sticky md:top-0">
              {template ? (
                <>
                  <p className="text-muted-foreground text-xs font-medium">Live preview</p>
                  <TemplatePreview
                    template={template}
                    values={previewValues}
                    headerImageUrl={hasCover ? firstImage?.preview : null}
                  />
                </>
              ) : (
                <div className="rounded-xl border p-4 space-y-2">
                  {firstImage?.preview && (
                    <img
                      src={firstImage.preview}
                      alt="Cover preview"
                      className="w-full rounded-lg"
                    />
                  )}
                  <strong>
                    {heading || 'Brochure'} for {firstName}
                  </strong>
                  <p className="whitespace-pre-wrap break-words text-sm">{notes}</p>
                </div>
              )}
              {hasCover && !firstImage && (
                <p className="text-muted-foreground text-xs">
                  Your first photo replaces the cover image.
                </p>
              )}
            </aside>
          </div>
        )}
        {!template && !custom && !sentTo && error && (
          <p role="alert" className="text-destructive text-sm break-words">
            {error}
          </p>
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
