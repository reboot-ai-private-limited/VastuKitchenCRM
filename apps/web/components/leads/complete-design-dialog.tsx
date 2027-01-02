'use client';

import type { LeadDesignDto, LeadWorkKind } from '@vastu/contracts';
import { Checkbox } from '@/components/ui/checkbox';

import type { DesignMediaInputDto, UploadTicketDto } from '@vastu/contracts';
import { CheckCircle2, FileText, Film, ImagePlus, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { uploadBatch } from '@/lib/upload-batch';
import { ApiError } from '@/lib/api/client';
import { signLeadDesignUpload, useCompleteLeadDesign } from '@/lib/api/leads';
import {
  deleteUpload,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_MB,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_MB,
  ticketForm,
  ticketResponse,
  VISIT_MAX_MEDIA,
} from '@/lib/upload';

interface UploadedDesignItem {
  localId: string;
  file: File;
  previewUrl: string | null;
  name: string;
  kind: 'IMAGE' | 'VIDEO' | 'FILE';
  progress: number;
  media?: DesignMediaInputDto;
  error?: string;
}

function uploadDesignFileToTicket(
  ticket: UploadTicketDto,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<DesignMediaInputDto> {
  return new Promise((resolve, reject) => {
    const form = ticketForm(ticket, file);
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.timeout = 180_000;
    xhr.ontimeout = () => reject(new Error('Upload timed out.'));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let reason = `Upload failed (HTTP ${xhr.status}).`;
        try {
          const j = JSON.parse(xhr.responseText) as {
            message?: string;
            error?: { message?: string };
          };
          reason = j.message ?? j.error?.message ?? reason;
        } catch {
          /* ignore */
        }
        return reject(new Error(reason));
      }
      try {
        const r = ticketResponse(ticket, file) as {
          public_id: string;
          resource_type?: string;
          format?: string;
          width?: number;
          height?: number;
          bytes?: number;
          duration?: number;
        };
        const kind = file.type.startsWith('video/')
          ? 'VIDEO'
          : file.type.startsWith('image/')
            ? 'IMAGE'
            : 'FILE';
        const resourceType =
          r.resource_type === 'image' || r.resource_type === 'video' || r.resource_type === 'raw'
            ? r.resource_type
            : undefined;
        resolve({
          kind,
          publicId: r.public_id,
          fileName: file.name,
          ...(r.width ? { width: Math.round(r.width) } : {}),
          ...(r.height ? { height: Math.round(r.height) } : {}),
          ...(r.bytes ? { bytes: Math.round(r.bytes) } : { bytes: file.size }),
          ...(typeof r.duration === 'number' ? { durationSec: Math.round(r.duration) } : {}),
          ...(resourceType ? { resourceType } : {}),
          ...(r.format ? { format: r.format } : {}),
        });
      } catch {
        reject(new Error('Could not read upload response.'));
      }
    };
    xhr.open('POST', ticket.url);
    xhr.send(form);
  });
}

const KIND_TEXT: Record<LeadWorkKind, { noun: string; files: string; done: string; hint: string }> =
  {
    MEASUREMENT: {
      noun: 'measurement',
      files: 'Measurement sheets, photos & drawings',
      done: 'Measurement done',
      hint: 'Attach the measurement sheet, site photos or drawings',
    },
    DESIGN: {
      noun: 'design',
      files: 'Design images, videos & files',
      done: 'Design done',
      hint: 'Attach 3D renders, walkthrough videos, or CAD/PDF drawings',
    },
    ESTIMATE: {
      noun: 'estimate',
      files: 'Estimate / BOQ files',
      done: 'Estimate done',
      hint: 'Attach the estimate, BOQ or costing sheet',
    },
  };

/** Adds a measurement, design or estimate entry; "Final" (the department lead or Admin) moves the lead on. */
export function CompleteDesignDialog({
  leadId,
  open,
  onOpenChange,
  kind = 'DESIGN',
  canFinal = true,
  editing = null,
}: {
  leadId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  kind?: LeadWorkKind;
  canFinal?: boolean;
  editing?: LeadDesignDto | null;
}) {
  const complete = useCompleteLeadDesign(leadId, kind);
  const text = KIND_TEXT[kind];
  const [final, setFinal] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState(editing?.note ?? '');
  const [items, setItems] = useState<UploadedDesignItem[]>([]);
  const attachmentCount = items.length + (editing?.media.length ?? 0);
  const [error, setError] = useState<string | null>(null);

  const failed = items.filter((i) => i.error);
  const uploading = items.some((i) => !i.media && !i.error);

  function cleanupUnused(list: UploadedDesignItem[]) {
    for (const item of list) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      if (item.media) deleteUpload(item.media.publicId);
    }
  }

  function close(nextOpen: boolean) {
    if (complete.isPending || uploading) return;
    if (!nextOpen) {
      cleanupUnused(items);
      setNote('');
      setItems([]);
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const remaining = VISIT_MAX_MEDIA - attachmentCount;
    if (remaining <= 0) {
      setError(`You can attach up to ${VISIT_MAX_MEDIA} files per ${text.noun}.`);
      return;
    }
    if (fileList.length > remaining)
      setError(`Only the first ${remaining} files fit. The limit is ${VISIT_MAX_MEDIA}.`);
    const picked = Array.from(fileList).slice(0, remaining);
    const valid: File[] = [];
    for (const f of picked) {
      const isImg = f.type.startsWith('image/');
      if (isImg && f.size > MAX_IMAGE_BYTES) {
        setError(`${f.name} is over ${MAX_IMAGE_MB} MB.`);
        continue;
      }
      if (f.size > MAX_VIDEO_BYTES) {
        setError(`${f.name} is over ${MAX_VIDEO_MB} MB.`);
        continue;
      }
      valid.push(f);
    }
    if (valid.length === 0) return;

    const entries: UploadedDesignItem[] = valid.map((f) => {
      const kind = f.type.startsWith('video/')
        ? 'VIDEO'
        : f.type.startsWith('image/')
          ? 'IMAGE'
          : 'FILE';
      return {
        file: f,
        localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        previewUrl: kind === 'FILE' ? null : URL.createObjectURL(f),
        name: f.name,
        kind,
        progress: 0,
      };
    });
    setItems((prev) => [...prev, ...entries]);

    await runUploads(entries);
  }

  async function runUploads(batch: UploadedDesignItem[]) {
    const patch = (entry: UploadedDesignItem, update: Partial<UploadedDesignItem>) =>
      setItems((prev) => prev.map((x) => (x.localId === entry.localId ? { ...x, ...update } : x)));
    await uploadBatch(
      batch,
      () => signLeadDesignUpload(leadId, kind),
      async (entry, ticket) => {
        const media = await uploadDesignFileToTicket(ticket, entry.file, (progress) =>
          patch(entry, { progress }),
        );
        patch(entry, { progress: 1, media });
      },
      (entry, error) => patch(entry, { error }),
    );
  }

  function retryFailed() {
    setItems((prev) =>
      prev.map((item) => {
        if (!item.error) return item;
        const { error, ...rest } = item;
        return { ...rest, progress: 0 };
      }),
    );
    void runUploads(failed);
  }

  function removeItem(localId: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target) {
        if (target.previewUrl) URL.revokeObjectURL(target.previewUrl);
        if (target.media) deleteUpload(target.media.publicId);
      }
      return prev.filter((i) => i.localId !== localId);
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (uploading || failed.length) return;
    const uploaded = items.flatMap((i) => (i.media ? [i.media] : []));
    if (!note.trim() && uploaded.length === 0 && !editing?.media.length) {
      setError('Add a note or at least one file.');
      return;
    }
    setError(null);
    complete.mutate(
      {
        ...(editing && { editEntry: { id: editing.id, previousNote: editing.note } }),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(uploaded.length > 0 ? { media: uploaded } : {}),
        final: canFinal && final,
      },
      {
        onSuccess: () => {
          toast.success(
            editing
              ? `${text.noun[0]!.toUpperCase()}${text.noun.slice(1)} updated`
              : canFinal && final
                ? `Final ${text.noun} saved`
                : `${text.noun[0]!.toUpperCase()}${text.noun.slice(1)} added`,
          );
          setFinal(false);
          for (const i of items) if (i.previewUrl) URL.revokeObjectURL(i.previewUrl);
          setNote('');
          setItems([]);
          setError(null);
          onOpenChange(false);
        },
        onError: (er) =>
          setError(er instanceof ApiError ? er.message : 'Could not save design. Try again.'),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Edit' : 'Add'} {text.noun}
            </DialogTitle>
            <DialogDescription>
              {editing ? 'Existing attachments are kept. You can add more files.' : text.hint} Up to{' '}
              {VISIT_MAX_MEDIA} files.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <p role="alert" className="bg-danger-soft text-danger rounded-md p-2.5 text-xs">
              {error}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="design-note">Notes</Label>
            <Textarea
              id="design-note"
              rows={3}
              maxLength={2000}
              placeholder="e.g. 3D renders and initial BOQ estimate ready for client presentation..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{text.files}</Label>
              <span className="text-muted-foreground text-xs">
                {attachmentCount}/{VISIT_MAX_MEDIA}
              </span>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*,.pdf,.dwg,.dxf,.zip,.xls,.xlsx,.csv,.doc,.docx"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading || complete.isPending || attachmentCount >= VISIT_MAX_MEDIA}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus /> Add files
            </Button>

            {failed.length > 0 && (
              <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploading}
                  onClick={retryFailed}
                >
                  Retry failed uploads ({failed.length})
                </Button>
                <span>Retry or remove failed files before saving.</span>
              </div>
            )}
            {items.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                {items.map((item) => (
                  <div
                    key={item.localId}
                    className="bg-secondary relative aspect-square overflow-hidden rounded-lg border"
                  >
                    {item.kind === 'VIDEO' && item.previewUrl ? (
                      <video src={item.previewUrl} muted className="size-full object-cover" />
                    ) : item.kind === 'IMAGE' && item.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center">
                        <FileText className="text-muted-foreground size-6" aria-hidden />
                        <span className="line-clamp-2 text-[0.625rem] font-medium break-all">
                          {item.name}
                        </span>
                      </div>
                    )}
                    {item.kind === 'VIDEO' && (
                      <span className="bg-foreground/70 text-background absolute bottom-1 left-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.625rem] font-medium">
                        <Film className="size-2.5" aria-hidden /> Video
                      </span>
                    )}
                    {!item.media && !item.error && (
                      <div className="bg-background/70 absolute inset-0 grid place-items-center">
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          <Loader2 className="size-3.5 animate-spin" />{' '}
                          {Math.round(item.progress * 100)}%
                        </span>
                      </div>
                    )}
                    {item.error && (
                      <div className="bg-danger/85 text-white absolute inset-0 grid place-items-center p-1.5 text-center text-[0.625rem]">
                        {item.error}
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      disabled={(!item.media && !item.error) || complete.isPending}
                      onClick={() => removeItem(item.localId)}
                      className="bg-background/85 text-foreground hover:bg-background absolute top-1 right-1 rounded-full p-0.5 shadow-sm"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {canFinal && (
            <label className="flex items-start gap-2.5 rounded-lg border p-3 text-sm">
              <Checkbox
                checked={final}
                onCheckedChange={(v) => setFinal(v === true)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">This is the final {text.noun}</span>
                <span className="text-muted-foreground block text-xs">
                  Moves the lead to <strong>{text.done}</strong>. Leave it off for a draft.
                </span>
              </span>
            </label>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={complete.isPending || uploading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={complete.isPending || uploading || failed.length > 0}>
              <CheckCircle2 />
              {complete.isPending
                ? 'Saving…'
                : uploading
                  ? 'Uploading…'
                  : canFinal && final
                    ? `Save final ${text.noun}`
                    : editing
                      ? 'Save changes'
                      : `Add ${text.noun}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
