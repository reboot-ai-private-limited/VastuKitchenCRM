'use client';

import {
  brochureVideosSchema,
  personalizeBrochure,
  missingBrochureFields,
  type BrochureLibraryView,
  type BrochureMaster,
} from '@vastu/contracts';
import {
  TRACKED_BROCHURE_KEY,
  brochureDescriptionDefault,
  supportsTrackedBrochure,
  brochureLinkFields,
  prepareBrochureLinks,
  readBrochureLinks,
  type BrochureLinks,
} from '@vastu/contracts';
import { BrochurePreview, VideoFields, type Videos } from '@/components/proposals/brochure-tools';
import { brochureWebp } from '@/lib/brochure-webp';
import { useAuth } from '@/lib/auth';
import {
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
import { signProposalFileUpload, useCreateProposal, useBrochureLibrary } from '@/lib/api/proposals';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
import { fileKindOf } from '@/components/proposals/files-proposal';
import { uploadFileToTicket } from '@/lib/upload-file';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { isBrochureTemplate, slotLabel } from '@/lib/whatsapp-template';
import { useQueryClient } from '@tanstack/react-query';

const MAX_PHOTOS = 40;
const MAX_BYTES = 10 * 1024 * 1024;

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface Photo {
  key: string;
  file: File;
  /** Object URL for images; null for a PDF. */
  url: string;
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

  const library = useBrochureLibrary(open);
  const [videos, setVideos] = useState<Videos>([]);
  const [master, setMaster] = useState<{
    id: string;
    revision: number;
    files: BrochureMaster['files'];
    urls: BrochureLibraryView['urls'];
  }>();
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const tracked = templateId === 'tracked-link';
  const [selected, setSelected] = useState('');
  const coverFile = master?.files.find((f) => f.kind === 'IMAGE');
  const masterCover = coverFile && master?.urls[coverFile.publicId];
  const eligible = (templates.data ?? []).filter(supportsTrackedBrochure);
  const approved =
    eligible.find((t) => t.id === selected) ??
    (!selected && eligible.length === 1 ? eligible[0] : null);
  const [heading, setHeading] = useState('');
  const [message, setMessage] = useState('');
  const { user } = useAuth();
  const [links, setLinks] = useState<BrochureLinks>({});
  const [linkStatus, setLinkStatus] = useState('');
  const { notes, saved, error: linkError } = prepareBrochureLinks(message, tracked ? links : {});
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
  const suggestion = brochureDescriptionDefault(tracked ? template : null, message);
  const previewValues: Record<string, string> = {
    'body.1': firstName,
    ...(suggestion !== undefined ? { 'body.2': suggestion } : {}),
    ...values,
  };
  const effective = (id: string) => (previewValues[id] ?? '').trim();
  // {{1}} starts as the lead's first name but can be changed (e.g. "Mr Sen"); every slot is editable.
  const extra = fillable;
  const missing = fillable.filter((v) => !effective(v.id));
  const parsedPhone = phoneSchema.safeParse(phone);
  // Only a template with an image header has a cover; the first photo fills it.
  const hasCover = template?.headerMedia?.format === 'IMAGE';
  const firstImage = photos.find((p) => p.preview);
  const unresolved = master ? missingBrochureFields(heading, message) : '';
  const readyFiles = !!masterCover || !!firstImage;
  const canSend =
    (!tracked || brochureVideosSchema.safeParse(videos).success) &&
    !unresolved &&
    heading.length <= 200 &&
    !!template &&
    (!tracked || (!linkError && !!heading.trim() && readyFiles && !!message.trim())) &&
    missing.length === 0 &&
    (!!master || photos.length > 0) &&
    parsedPhone.success &&
    !busy &&
    !sentTo;

  function chooseMaster(b: BrochureMaster) {
    const lib = library.data;
    if (!lib || !lead) return;
    const text = personalizeBrochure(b, lead, user);
    setVideos(b.videos ?? []);
    setMaster({ id: b.id, revision: lib.revision, files: b.files, urls: lib.urls });
    setHeading(text.title);
    setMessage(text.description);
    setLinks({ ...lib.links });
    setLinkStatus('');
    setTemplateId('tracked-link');
    setSelected(lib.templateId);
    setValues({});
    setError(null);
    photos.forEach((p) => {
      URL.revokeObjectURL(p.preview ?? p.url);
    });
    setPhotos([]);
    requestId.current = newRequestId();
  }
  function clearMaster() {
    setVideos([]);
    if (master) {
      setMaster(undefined);
      setHeading('');
      setMessage('');
      setLinks({});
      setSelected('');
      setValues({});
    }
  }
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
      toast.error('Only WebP, JPG, PNG and PDF files can be added.');
    if (chosen.some((f) => f.size > MAX_BYTES)) toast.error('Files must be 10 MB or smaller.');
    const ok = chosen.filter((f) => f.size <= MAX_BYTES).slice(0, room);
    setPhotos((p) => [
      ...p,
      ...ok.map((file) => ({
        key: newRequestId(),
        file,
        url: fileKindOf(file) === 'IMAGE' ? '' : URL.createObjectURL(file),
        preview: fileKindOf(file) === 'IMAGE' ? URL.createObjectURL(file) : null,
      })),
    ]);
  }

  function removePhoto(key: string) {
    const removed = photos.find((p) => p.key === key);
    if (removed) URL.revokeObjectURL(removed.preview ?? removed.url);
    setPhotos((p) => p.filter((x) => x.key !== key));
  }

  function reset() {
    setVideos([]);
    setMaster(undefined);
    photos.forEach((p) => URL.revokeObjectURL(p.preview ?? p.url));
    setPhotos([]);
    setTemplateId(null);
    setValues({});
    setMessage('');
    setHeading('');
    setLinks({});
    setLinkStatus('');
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
    if (!canSend || !template || !parsedPhone.success) return;
    setBusy(true);
    setError(null);
    try {
      setStage('Creating brochure…');
      let proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        ...(master && { brochureMaster: { id: master.id, revision: master.revision } }),
        ...(tracked ? { templateKey: TRACKED_BROCHURE_KEY, brochureVideos: videos } : {}),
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
        const file = await brochureWebp(photo.file);
        const ticket = await signProposalFileUpload(proposal.id);
        const up = await uploadFileToTicket(ticket, file, () => {});
        const kind = fileKindOf(file);
        const ext = kind === 'IMAGE' ? 'webp' : file.name.split('.').pop()?.toLowerCase();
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
              ? template && suggestion === undefined
                ? 'WhatsApp sends one cover photo, the template text and a tracked link. The description appears on the linked page.'
                : 'WhatsApp sends one cover photo and a tracked link. Check the message preview before sending.'
              : template
                ? `To ${lead.name}. The preview shows exactly what they will get.`
                : `Create a brochure or choose an approved template for ${lead.name}.`}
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
        ) : !template && !tracked ? (
          <section className="space-y-4">
            {library.isLoading && (
              <p className="text-muted-foreground text-sm">Loading saved brochures…</p>
            )}
            {library.isError && (
              <Button variant="outline" onClick={() => library.refetch()}>
                Retry saved brochures
              </Button>
            )}
            {library.data?.entries.some((b) => b.active) && (
              <div className="space-y-2">
                <h3 className="font-medium text-sm">Saved brochures</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {library.data.entries
                    .filter(
                      (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
                    )
                    .map((b) => (
                      <button
                        type="button"
                        key={b.id}
                        className="flex items-center gap-3 rounded-lg border p-3 text-left text-sm hover:bg-secondary"
                        onClick={() => chooseMaster(b)}
                      >
                        <BookOpen className="size-4 shrink-0 text-primary" />
                        <span className="truncate">{b.title}</span>
                      </button>
                    ))}
                </div>
              </div>
            )}
            <Button
              onClick={() => {
                setTemplateId('tracked-link');
                setSelected('');
                setValues({});
                setError(null);
                requestId.current = newRequestId();
              }}
            >
              Create brochure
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
            <h3 className="font-medium text-sm">WhatsApp templates</h3>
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
                      {tracked || !template ? 'Create brochure' : title(template)}
                    </span>
                  </StepTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      clearMaster();
                      setTemplateId(null);
                    }}
                  >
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
                    {selected && !template && !templates.isLoading && (
                      <p role="alert" className="text-sm">
                        Saved template unavailable. Choose another approved template.
                      </p>
                    )}
                    {!eligible.length && (
                      <p role="status" className="text-sm">
                        {templates.isLoading
                          ? 'Loading templates…'
                          : 'No compatible template available. Check WhatsApp access and the approved image template’s CRM link button.'}
                      </p>
                    )}
                    {!readyFiles && (
                      <p className="text-muted-foreground text-xs">
                        Add a photo for the WhatsApp cover.
                      </p>
                    )}
                  </>
                )}
                {tracked && (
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
                            : v.id === 'body.2' && suggestion !== undefined
                              ? 'WhatsApp description'
                              : slotLabel(v.id, template?.name ?? '')}
                        </Label>
                        <Input
                          id={`bro-${v.id}`}
                          value={previewValues[v.id] ?? ''}
                          onChange={(e) => setValues((x) => ({ ...x, [v.id]: e.target.value }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                {master ? (
                  <>
                    <StepTitle n={2}>Saved brochure files</StepTitle>
                    {master.files.map((f) => (
                      <a
                        key={f.publicId}
                        href={master.urls[f.publicId]}
                        target="_blank"
                        rel="noreferrer"
                        className="block text-primary text-sm underline"
                      >
                        {f.name}
                      </a>
                    ))}
                  </>
                ) : (
                  <>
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
                      <span className="text-xs">Photos saved as WebP · PDF · up to 10 MB each</span>
                    </button>
                    <input
                      ref={picker}
                      type="file"
                      accept="image/webp,image/jpeg,image/png,application/pdf"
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
                  </>
                )}
                {unresolved && (
                  <p role="alert" className="text-destructive text-sm">
                    Replace these fields in the title or description: {unresolved}
                  </p>
                )}
                {tracked && <Label htmlFor="brochure-description">Description (required)</Label>}
                <Textarea
                  id="brochure-description"
                  rows={2}
                  maxLength={suggestion !== undefined ? 1000 : 2000}
                  placeholder={
                    tracked
                      ? 'Describe this brochure'
                      : 'Add text and paste https:// links to YouTube, your website or social pages'
                  }
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                {tracked && (
                  <fieldset className="space-y-3" disabled={busy}>
                    <legend className="text-sm font-medium">
                      Website and social links (optional)
                    </legend>
                    <VideoFields videos={videos} onChange={setVideos} />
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
                  {!master && photos.length === 0 ? 'Add at least one photo or PDF.' : ''}
                </p>
                <div className="flex flex-wrap gap-2">
                  {tracked && (
                    <BrochurePreview
                      title={heading}
                      notes={notes}
                      customer={lead.name}
                      sender={user?.name ?? 'Sales Team'}
                      company={library.data?.company}
                      videos={videos}
                      files={
                        master
                          ? master.files.map((f) => ({ ...f, url: master.urls[f.publicId] ?? '' }))
                          : photos.map((p) => ({
                              name: p.file.name,
                              kind: p.preview ? 'IMAGE' : 'PDF',
                              url: p.preview ?? p.url,
                            }))
                      }
                    />
                  )}
                  <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                    Cancel
                  </Button>
                  <Button onClick={() => void send()} disabled={!canSend}>
                    <Send />{' '}
                    {busy ? stage || 'Sending…' : tracked ? 'Send on WhatsApp' : 'Send brochure'}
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
                    headerImageUrl={hasCover ? (masterCover ?? firstImage?.preview) : null}
                  />
                </>
              ) : (
                <div className="rounded-xl border p-4 space-y-2">
                  {(masterCover || firstImage?.preview) && (
                    // Signed storage URLs and local file previews must load directly.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={masterCover || firstImage?.preview || undefined}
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
              {hasCover && !readyFiles && (
                <p className="text-muted-foreground text-xs">
                  Your first photo replaces the cover image.
                </p>
              )}
            </aside>
          </div>
        )}
        {!template && !tracked && !sentTo && error && (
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
