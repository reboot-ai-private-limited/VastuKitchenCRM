'use client';
import { ErrorState } from '@/components/common/error-state';

import {
  brochureWhatsappUrl,
  brochureVideosSchema,
  personalizeBrochure,
  missingBrochureFields,
  type BrochureLibraryView,
  type BrochureMaster,
} from '@vastu/contracts';
import {
  TRACKED_BROCHURE_KEY,
  brochureDescriptionDefault,
  brochureTemplateIssue,
  brochureMessageSlots,
  brochureTemplateSelection,
  brochureLinkFields,
  prepareBrochureLinks,
  readBrochureLinks,
  type BrochureLinks,
} from '@vastu/contracts';
import { BrochurePreview, VideoFields, type Videos } from '@/components/proposals/brochure-tools';
import { useAuth } from '@/lib/auth';
import {
  formatInternationalPhone,
  phoneSchema,
  type LeadDto,
  type SendProposalResponseDto,
  type ProposalDto,
  type SendProposalWhatsappBodyDto,
  type SendProposalWhatsappResponseDto,
  type WhatsappTemplateDto,
} from '@vastu/contracts';
import { ArrowLeft, Pencil, Check, Search, Send } from 'lucide-react';
import { useRef, useState } from 'react';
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
import { useCreateProposal, useBrochureLibrary } from '@/lib/api/proposals';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
import { TemplatePreview } from '@/components/whatsapp/template-preview';
import { slotLabel } from '@/lib/whatsapp-template';
import { useQueryClient } from '@tanstack/react-query';

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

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
  const [values, setValues] = useState<Record<string, string>>({});

  const [quickSend, setQuickSend] = useState(false);
  const lib = library.data;
  const cardTemplate = brochureTemplateSelection(
    templates.data ?? [],
    lib?.templateId ?? '',
  ).selected;
  const tracked = !!master;
  const [selected, setSelected] = useState('');
  const coverFile = master?.files.find((f) => f.kind === 'IMAGE');
  const masterCover = coverFile && master?.urls[coverFile.publicId];
  const { eligible, selected: approved } = brochureTemplateSelection(
    templates.data ?? [],
    selected,
  );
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
  const [manualUrl, setManualUrl] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const requestId = useRef(newRequestId());

  // Brochure templates are the ones named brochure_…; every other template is an ordinary message.

  const template: WhatsappTemplateDto | null = tracked ? (approved ?? null) : null;

  const fillable = brochureMessageSlots(template).filter((v) => !v.id.startsWith('button.'));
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

  const unresolved = master ? missingBrochureFields(heading, message) : '';
  const readyFiles = !!masterCover;
  const canShare =
    brochureVideosSchema.safeParse(videos).success &&
    !unresolved &&
    heading.length <= 200 &&
    !linkError &&
    !!heading.trim() &&
    readyFiles &&
    !!message.trim() &&
    !!master &&
    parsedPhone.success &&
    !busy &&
    !sentTo;

  const canSend = canShare && !!template && missing.length === 0;

  function chooseMaster(b: BrochureMaster, quick = false) {
    if (!lib || !lead) return;
    setQuickSend(quick);
    const text = personalizeBrochure(b, lead, user);
    setVideos(b.videos ?? []);
    setMaster({ id: b.id, revision: lib.revision, files: b.files, urls: lib.urls });
    setHeading(text.title);
    setMessage(text.description);
    setLinks({ ...lib.links });
    setLinkStatus('');
    setSelected(lib.templateId);
    setValues({});
    setError(null);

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

  function reset() {
    setVideos([]);
    setMaster(undefined);

    setValues({});
    setMessage('');
    setHeading('');
    setLinks({});
    setLinkStatus('');
    setQuery('');
    setError(null);
    setManualUrl('');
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

  async function send(manual = false) {
    if (!canShare || !master || !parsedPhone.success || (!manual && !canSend)) return;
    // Reserve the tab during the click. Browsers can block popups after the API calls.
    const tab = manual ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    setBusy(true);
    setError(null);
    try {
      setStage('Preparing brochure…');
      const proposal: ProposalDto = await create.mutateAsync({
        leadId: lead.id,
        kind: 'BROCHURE',
        brochureMaster: { id: master.id, revision: master.revision },
        templateKey: TRACKED_BROCHURE_KEY,
        brochureVideos: videos,
        title: heading.trim(),
        items: [],
        discount: 0,
        gstPercent: 0,
        ...(notes ? { notes } : {}),
      });

      if (manual) {
        const res = await api<SendProposalResponseDto>(`/proposals/${proposal.id}/send`, {
          method: 'POST',
        });
        const url = brochureWhatsappUrl(
          parsedPhone.data,
          lead.name,
          heading.trim(),
          res.publicUrl,
          user?.name,
        );
        setManualUrl(url);
        if (tab && !tab.closed) tab.location.replace(url);
        return;
      }
      if (!template) return;
      const variables: Record<string, string> = {};
      for (const v of fillable) variables[v.id] = effective(v.id);
      for (const v of buttonSlots) variables[v.id] = '';
      const cover = hasCover ? proposal.files.find((f) => f.kind === 'IMAGE')?.url : undefined;
      if (!cover) throw new Error('A cover image is required for WhatsApp.');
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

      if (res.delivery === 'not_configured') {
        setError(
          'Sending from here is not set up yet, so nothing was sent. Share the link yourself: ' +
            res.publicUrl,
        );
      } else {
        setSentTo(res.sentTo);
        toast.success('Submitted to WhatsApp');
      }
    } catch (e) {
      tab?.close();
      requestId.current = newRequestId();
      setError(
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Please try again.',
      );
    } finally {
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      setBusy(false);
      setStage('');
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Send brochure on WhatsApp</DialogTitle>
          <DialogDescription>
            {tracked
              ? template && suggestion === undefined
                ? 'The API sends the cover and template. Send on WhatsApp opens a prefilled message with the tracked link.'
                : 'Use the API for a cover and template, or open WhatsApp to send the tracked link yourself.'
              : template
                ? `To ${lead.name}. The preview shows exactly what they will get.`
                : `Choose a saved brochure for ${lead.name}.`}
          </DialogDescription>
        </DialogHeader>

        {manualUrl ? (
          <div className="space-y-3 py-6 text-center">
            <p>The tracked link is ready. Press Send in WhatsApp to finish.</p>
            <Button asChild>
              <a href={manualUrl} target="_blank" rel="noreferrer">
                Open WhatsApp
              </a>
            </Button>
            <Button variant="outline" onClick={() => close(false)}>
              Done
            </Button>
          </div>
        ) : sentTo ? (
          <div className="space-y-3 py-6 text-center">
            <Check className="text-success mx-auto size-8" aria-hidden />
            <p className="font-medium">
              Submitted to WhatsApp for {formatInternationalPhone(sentTo)}
            </p>
            <p className="text-muted-foreground text-sm">
              Delivery is unconfirmed. You can check when the customer opens the link.
            </p>
            <Button onClick={() => close(false)}>Done</Button>
          </div>
        ) : !template && !tracked ? (
          <section className="space-y-4">
            {library.isLoading && (
              <p className="text-muted-foreground text-sm">Loading saved brochures…</p>
            )}
            {library.isError && (
              <ErrorState
                title="Couldn’t load saved brochures"
                error={library.error}
                onRetry={() => void library.refetch()}
              />
            )}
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
            {library.data?.entries.some((b) => b.active) && (
              <div className="space-y-2">
                <h3 className="font-medium text-sm">Saved brochures</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {lib?.entries
                    .filter(
                      (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
                    )
                    .map((b) => {
                      const text = personalizeBrochure(b, lead, user);
                      const files = b.files.map((f) => ({ ...f, url: lib.urls[f.publicId] ?? '' }));
                      const cover = files.find((f) => f.kind === 'IMAGE')?.url;
                      const description = brochureDescriptionDefault(
                        cardTemplate ?? null,
                        text.description,
                      );
                      return (
                        <article
                          key={b.id}
                          className="flex min-w-0 flex-col gap-3 rounded-2xl border p-3"
                        >
                          {cardTemplate ? (
                            <TemplatePreview
                              className="grow"
                              template={cardTemplate}
                              headerImageUrl={cover}
                              values={{
                                'body.1': firstName,
                                ...(description ? { 'body.2': description } : {}),
                              }}
                            />
                          ) : (
                            <div className="grow rounded-2xl bg-[#e5ddd5] p-3">
                              <div className="rounded-lg bg-white p-2 text-sm shadow-sm">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                {cover && (
                                  <img
                                    src={cover}
                                    loading="lazy"
                                    alt=""
                                    className="mb-2 aspect-video w-full rounded-md object-cover"
                                  />
                                )}
                                <p className="line-clamp-4 break-words">{text.description}</p>
                              </div>
                            </div>
                          )}
                          <h4 className="break-words text-sm font-semibold">{text.title}</h4>
                          <div className="flex flex-wrap gap-1.5 [&>button]:grow [&>button]:px-2">
                            <Button variant="outline" size="sm" onClick={() => chooseMaster(b)}>
                              <Pencil /> Edit
                            </Button>
                            <BrochurePreview
                              compact
                              title={text.title}
                              notes={prepareBrochureLinks(text.description, lib.links).notes}
                              customer={lead.name}
                              sender={user?.name ?? 'Sales Team'}
                              senderPhone={user?.phone}
                              company={lib.company}
                              videos={b.videos ?? []}
                              files={files}
                            />
                            <Button size="sm" onClick={() => chooseMaster(b, true)}>
                              <Send /> Send
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                </div>
              </div>
            )}
            {library.data &&
              !library.data.entries.some(
                (b) => b.active && b.title.toLowerCase().includes(query.trim().toLowerCase()),
              ) && (
                <p className="text-sm text-muted-foreground">
                  {library.data.entries.some((b) => b.active)
                    ? 'No matching brochures.'
                    : 'No active brochures. Add one in Brochure Master.'}
                </p>
              )}
          </section>
        ) : (
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="min-w-0 space-y-6">
              {quickSend ? (
                <div className="space-y-3">
                  <Button variant="ghost" size="sm" disabled={busy} onClick={clearMaster}>
                    <ArrowLeft /> Change brochure
                  </Button>
                  <h3 className="font-semibold">{heading}</h3>
                  {(!template || missing.length > 0 || unresolved || linkError || !readyFiles) && (
                    <p className="text-sm text-muted-foreground">
                      {linkError ||
                        (!readyFiles
                          ? 'Cover unavailable.'
                          : unresolved || missing.length
                            ? 'Edit the brochure to complete missing fields.'
                            : 'Select an approved template in Edit to send via the API.')}
                    </p>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setQuickSend(false)}
                  >
                    <Pencil /> Edit
                  </Button>
                </div>
              ) : (
                <>
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <StepTitle n={1}>
                        <span className="capitalize">Personalize brochure</span>
                      </StepTitle>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          clearMaster();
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
                          disabled={busy || !eligible.length}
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
                              : templates.isError
                                ? templates.error.message
                                : brochureTemplateIssue(templates.data ?? [])}
                          </p>
                        )}
                        {!eligible.length && !templates.isLoading && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={templates.isFetching}
                            onClick={() => void templates.refetch()}
                          >
                            Refresh templates
                          </Button>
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
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                          {master.files.map((f) => (
                            <a
                              key={f.publicId}
                              href={master.urls[f.publicId]}
                              target="_blank"
                              rel="noreferrer"
                              title={f.name}
                              className="group min-w-0 overflow-hidden rounded-lg border hover:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <div className="relative grid aspect-[4/3] place-items-center overflow-hidden bg-muted text-xs font-semibold text-muted-foreground">
                                {f.kind === 'IMAGE' ? (
                                  <>
                                    <span>Photo</span>
                                    {/* Signed storage URLs must load directly. */}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={master.urls[f.publicId]}
                                      alt=""
                                      loading="lazy"
                                      decoding="async"
                                      onError={(event) =>
                                        event.currentTarget.removeAttribute('src')
                                      }
                                      className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105"
                                    />
                                  </>
                                ) : f.kind === 'VIDEO' ? (
                                  '▶ Video'
                                ) : (
                                  'PDF'
                                )}
                                {f === coverFile && (
                                  <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-xs text-white">
                                    Cover
                                  </span>
                                )}
                              </div>
                              <span className="line-clamp-2 break-words px-2 my-2 text-xs font-medium">
                                {f.name}
                              </span>
                            </a>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {unresolved && (
                      <p role="alert" className="text-destructive text-sm">
                        Replace these fields in the title or description: {unresolved}
                      </p>
                    )}
                    {tracked && (
                      <Label htmlFor="brochure-description">Description (required)</Label>
                    )}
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
                          {linkError ||
                            linkStatus ||
                            'Saved for your account in this browser only.'}
                        </p>
                      </fieldset>
                    )}
                  </section>
                </>
              )}
              <section className="space-y-2.5">
                {quickSend ? (
                  <Label htmlFor="bro-phone">Send to</Label>
                ) : (
                  <StepTitle n={3}>Send to</StepTitle>
                )}
                <PhoneInput id="bro-phone" value={phone} onChange={setPhone} />
              </section>

              {error && (
                <p role="alert" className="text-destructive text-sm break-words">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {tracked && (
                    <BrochurePreview
                      title={heading}
                      notes={notes}
                      customer={lead.name}
                      sender={user?.name ?? 'Sales Team'}
                      senderPhone={user?.phone}
                      company={library.data?.company}
                      videos={videos}
                      files={
                        master
                          ? master.files.map((f) => ({ ...f, url: master.urls[f.publicId] ?? '' }))
                          : []
                      }
                    />
                  )}
                  <Button variant="outline" onClick={() => close(false)} disabled={busy}>
                    Cancel
                  </Button>
                  <Button onClick={() => void send()} disabled={!canSend}>
                    <Send /> {busy ? stage || 'Sending…' : 'Send via WA API'}
                  </Button>
                  <Button variant="outline" onClick={() => void send(true)} disabled={!canShare}>
                    Send on WhatsApp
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
                    headerImageUrl={hasCover ? masterCover : null}
                  />
                </>
              ) : (
                <div className="rounded-xl border p-4 space-y-2">
                  {masterCover && (
                    // Signed storage URLs and local file previews must load directly.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={masterCover || undefined}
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
