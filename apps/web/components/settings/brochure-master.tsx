'use client';
import { ErrorState } from '@/components/common/error-state';
import { BrochurePreview, VideoFields } from '@/components/proposals/brochure-tools';
import { brochureWebp } from '@/lib/brochure-webp';
import { useRef, useEffect, useState } from 'react';
import { useBrochureLibrary } from '@/lib/api/proposals';
import { useQueryClient } from '@tanstack/react-query';
import {
  brochureLibrarySchema,
  brochureLinkFields,
  brochureVariables,
  personalizeBrochure,
  prepareBrochureLinks,
  brochureTemplateIssue,
  brochureTemplateSelection,
  type BrochureMaster,
  type BrochureLibraryView,
  type UploadTicketDto,
} from '@vastu/contracts';
import { toast } from 'sonner';
import { api } from '@/lib/api/client';
import { uploadFileToTicket } from '@/lib/upload-file';
import { useWhatsappTemplates } from '@/lib/api/whatsapp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const path = '/proposals/brochure-master';
export function BrochureMasterEditor() {
  const q = useBrochureLibrary();
  const qc = useQueryClient();
  const templates = useWhatsappTemplates(true);
  const { eligible, selected: automatic } = brochureTemplateSelection(templates.data ?? [], '');
  const [draft, setDraft] = useState<BrochureLibraryView>();
  const [current, select] = useState('');
  const local = useRef<Record<string, string>>({});
  const [progress, setProgress] = useState('');
  useEffect(() => {
    const urls = local.current;
    return () => Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const data = draft ?? q.data;
  if (!data)
    return q.isError ? (
      <ErrorState title="Couldn’t load saved brochures" error={q.error} onRetry={() => void q.refetch()} />
    ) : (
      <p>Loading brochures…</p>
    );
  const entry = data.entries.find((b) => b.id === current);
  function add(source?: BrochureMaster) {
    if (!data) return;
    const item: BrochureMaster = {
      id: crypto.randomUUID(),
      active: true,
      title: source ? source.title + ' copy' : '',
      description: source?.description ?? '',
      files: source?.files ?? [],
      videos: source?.videos ?? [],
    };
    setDraft({ ...data, entries: [...data.entries, item] });
    select(item.id);
  }
  const update = (change: Partial<BrochureMaster>) =>
    setDraft({
      ...data,
      entries: data.entries.map((b) => (b.id === current ? { ...b, ...change } : b)),
    });
  async function upload(files: File[]) {
    if (!entry || !files.length) return;
    const send = async (file: File) => {
      const ticket = await api<UploadTicketDto>(path + '/upload/sign', { method: 'POST' });
      return uploadFileToTicket(ticket, file, () => {});
    };
    if (
      files.length + entry.files.length > 40 ||
      files.some(
        (f) =>
          !['image/webp', 'image/jpeg', 'image/png', 'video/mp4', 'application/pdf'].includes(
            f.type,
          ) ||
          f.size > (f.type === 'video/mp4' ? 60 : 10) * 1024 * 1024 ||
          !f.size,
      )
    ) {
      setError('Use up to 40 files. WebP, JPG, PNG and PDF up to 10 MB each, MP4 up to 60 MB.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = [...entry.files];
      for (const source of files) {
        setProgress('Uploading ' + (next.length - entry.files.length + 1) + ' of ' + files.length);
        const file = await brochureWebp(source);
        const up = await send(file);
        local.current[up.publicId] = URL.createObjectURL(file);
        next.push({
          ...up,
          name: file.name.slice(0, 120),
          kind:
            file.type === 'application/pdf' ? 'PDF' : file.type === 'video/mp4' ? 'VIDEO' : 'IMAGE',
          format: file.type.split('/')[1],
        });
        update({ files: [...next] });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setProgress('');
      setBusy(false);
    }
  }
  async function save() {
    const parsed = brochureLibrarySchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      const index = issue.path[1];
      if (typeof index === 'number' && draft?.entries[index]) select(draft.entries[index].id);
      setError(issue.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(path, { method: 'PUT', body: parsed.data });
      await qc.invalidateQueries({ queryKey: ['brochure-master'] });
      setDraft(undefined);
      toast.success('Brochure Master saved');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }
  const sample = entry
    ? personalizeBrochure(
        entry,
        { name: 'Sample Customer', phone: '0000000000' },
        { name: 'Sales Team', phone: data.company?.phone || '0000000000' },
      )
    : null;
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5 text-sm">
      <div>
        <h2 className="text-lg font-semibold">Brochure Master</h2>
        <p className="text-muted-foreground">
          Shared across the sales team. Changes apply to new sends only.
        </p>
      </div>
      <label className="grid gap-2 font-medium">
        Common WhatsApp template
        <select
          className="bg-background rounded-md border p-2 font-normal"
          value={data.templateId || automatic?.id || ''}
          onChange={(e) => setDraft({ ...data, templateId: e.target.value })}
        >
          <option value="">{automatic ? 'Use default template' : 'Choose when sending'}</option>
          {data.templateId && !eligible.some((t) => t.id === data.templateId) && (
            <option value={data.templateId || automatic?.id || ''}>Saved template unavailable</option>
          )}
          {eligible.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.language}
            </option>
          ))}
        </select>
      </label>
      {!eligible.length && !templates.isLoading && (
        <div className="space-y-2 text-sm">
          <p role="status">{templates.isError ? 'Could not load WhatsApp templates.' : brochureTemplateIssue(templates.data ?? [])}</p>
          <Button type="button" variant="outline" size="sm" disabled={templates.isFetching} onClick={() => void templates.refetch()}>Refresh templates</Button>
        </div>
      )}
      <details>
        <summary className="cursor-pointer font-medium">
          Common links, YouTube and Google Maps
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {brochureLinkFields.map((k) => (
            <label key={k}>
              {k}
              <Input
                placeholder={k === 'Google Maps' ? 'Full Maps place URL or embed URL' : 'https://'}
                value={data.links[k] ?? ''}
                onChange={(e) =>
                  setDraft({ ...data, links: { ...data.links, [k]: e.target.value } })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <div className="flex items-center justify-between border-t pt-4">
        <h3 className="font-semibold">Brochures ({data.entries.length})</h3>
        <Button size="sm" onClick={() => add()}>
          Add brochure
        </Button>
      </div>
      {!data.entries.length && (
        <p className="text-muted-foreground">
          Add a brochure with a cover image and description to make it available to Sales.
        </p>
      )}
      <div className="divide-y">
        {data.entries.map((b) => (
          <button
            type="button"
            key={b.id}
            aria-pressed={current === b.id}
            className="hover:bg-secondary aria-pressed:bg-secondary flex w-full items-center justify-between gap-2 p-3 text-left"
            onClick={() => select(b.id)}
          >
            <span className="truncate">{b.title || 'Untitled brochure'}</span>
            <span className="text-muted-foreground shrink-0 text-xs">
              {b.files.length} files · {b.active ? 'Active' : 'Inactive'}
            </span>
          </button>
        ))}
      </div>
      {entry && (
        <div className="grid gap-3 border-t pt-4">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={entry.active}
                onChange={(e) => update({ active: e.target.checked })}
              />
              Available to Sales
            </label>
            <Button size="sm" variant="outline" onClick={() => add(entry)}>
              Duplicate
            </Button>
          </div>
          <label>
            Brochure title
            <Input
              value={entry.title}
              maxLength={200}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            Description
            <Textarea
              rows={5}
              value={entry.description}
              maxLength={2000}
              onChange={(e) => update({ description: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {brochureVariables.map((k) => (
              <Button
                key={k}
                size="sm"
                variant="outline"
                onClick={() => update({ description: entry.description + '{{' + k + '}}' })}
              >
                {'{{' + k + '}}'}
              </Button>
            ))}
          </div>
          <p className="text-muted-foreground">
            Insert a variable above, or type a custom one like {'{{finish}}'} for Sales to replace
            before sending.
          </p>
          <label>
            Photos, PDFs and MP4 videos · First photo is the cover
            <Input
              type="file"
              multiple
              accept="image/webp,image/jpeg,image/png,application/pdf,video/mp4"
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground" role="status">
            {progress ||
              'Photos are stored as WebP. Up to 40 files. Images and PDFs up to 10 MB each, MP4 up to 60 MB.'}
          </p>
          {entry.files.map((f, i) => (
            <div key={f.publicId} className="flex items-center gap-2">
              {data.urls[f.publicId] || local.current[f.publicId] ? (
                <a
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary flex-1 truncate underline"
                  href={data.urls[f.publicId] || local.current[f.publicId]}
                >
                  {f.name}
                </a>
              ) : (
                <span className="flex-1 truncate">{f.name}</span>
              )}
              {f.kind !== 'IMAGE' && (
                <Input
                  aria-label={'Button label ' + (i + 1)}
                  className="w-32 sm:w-52"
                  value={f.name}
                  maxLength={120}
                  onChange={(e) =>
                    update({
                      files: entry.files.map((item, j) =>
                        j === i ? { ...item, name: e.target.value } : item,
                      ),
                    })
                  }
                />
              )}
              {i > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update({ files: [f, ...entry.files.filter((_, j) => j !== i)] })}
                >
                  Move first
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => update({ files: entry.files.filter((_, j) => j !== i) })}
              >
                Remove
              </Button>
            </div>
          ))}
          <VideoFields videos={entry.videos ?? []} onChange={(videos) => update({ videos })} />
          {sample && (
            <BrochurePreview
              title={sample.title}
              customer="Sample Customer"
              sender="Sales Team"
              company={data.company}
              notes={prepareBrochureLinks(sample.description, data.links).notes}
              videos={entry.videos ?? []}
              files={entry.files.map((f) => ({
                ...f,
                url: data.urls[f.publicId] ?? local.current[f.publicId] ?? '',
              }))}
            />
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button disabled={!draft} onClick={save}>
          {busy ? 'Working…' : 'Save Brochure Master'}
        </Button>
        {draft && (
          <Button
            variant="outline"
            onClick={() => {
              setDraft(undefined);
              setError('');
            }}
          >
            Discard changes
          </Button>
        )}
      </div>
    </fieldset>
  );
}
