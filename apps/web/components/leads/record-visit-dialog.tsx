'use client';

import {
  VISIT_PURPOSES,
  type UploadTicketDto,
  type VisitMediaInputDto,
  type VisitPurpose,
} from '@vastu/contracts';
import { Film, ImagePlus, Loader2, MapPin, X } from 'lucide-react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { VISIT_PURPOSE_LABEL } from '@/lib/leads';
import { uploadBatch } from '@/lib/upload-batch';
import { ApiError } from '@/lib/api/client';
import { signVisitMediaUpload, useRecordVisit } from '@/lib/api/leads';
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

interface UploadedItem {
  localId: string;
  file: File;
  previewUrl: string;
  name: string;
  kind: 'IMAGE' | 'VIDEO';
  progress: number;
  media?: VisitMediaInputDto;
  error?: string;
}

function uploadMediaToTicket(
  ticket: UploadTicketDto,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<VisitMediaInputDto> {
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
          width?: number;
          height?: number;
          bytes?: number;
          duration?: number;
        };
        const kind =
          r.resource_type === 'video' || file.type.startsWith('video/') ? 'VIDEO' : 'IMAGE';
        resolve({
          kind,
          publicId: r.public_id,
          ...(r.width ? { width: Math.round(r.width) } : {}),
          ...(r.height ? { height: Math.round(r.height) } : {}),
          ...(r.bytes ? { bytes: Math.round(r.bytes) } : { bytes: file.size }),
          ...(typeof r.duration === 'number' ? { durationSec: Math.round(r.duration) } : {}),
        });
      } catch {
        reject(new Error('Could not read upload response.'));
      }
    };
    xhr.open('POST', ticket.url);
    xhr.send(form);
  });
}

export function RecordVisitDialog({
  leadId,
  open,
  onOpenChange,
}: {
  leadId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const record = useRecordVisit(leadId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const [coords, setCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracyM: number;
  } | null>(null);
  const [purpose, setPurpose] = useState<VisitPurpose>('SITE');
  const [locating, setLocating] = useState(false);
  const [items, setItems] = useState<UploadedItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const failed = items.filter((i) => i.error);
  const uploading = items.some((i) => !i.media && !i.error);

  function cleanupUnused(list: UploadedItem[]) {
    for (const item of list) {
      URL.revokeObjectURL(item.previewUrl);
      if (item.media) deleteUpload(item.media.publicId);
    }
  }

  function close(nextOpen: boolean) {
    if (record.isPending || uploading) return;
    if (!nextOpen) {
      cleanupUnused(items);
      setNote('');
      setCoords(null);
      setItems([]);
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  function captureLocation() {
    if (!navigator.geolocation) {
      setError('Location is not supported in this browser.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
        });
        setLocating(false);
      },
      () => {
        setError('Could not read location. You can still save the visit without GPS.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const remaining = VISIT_MAX_MEDIA - items.length;
    if (remaining <= 0) {
      setError(`You can attach up to ${VISIT_MAX_MEDIA} photos/videos per visit.`);
      return;
    }
    if (fileList.length > remaining)
      setError(`Only the first ${remaining} files fit. The limit is ${VISIT_MAX_MEDIA}.`);
    const picked = Array.from(fileList).slice(0, remaining);
    const valid: File[] = [];
    for (const f of picked) {
      const isImg = f.type.startsWith('image/');
      const isVid = f.type.startsWith('video/');
      if (!isImg && !isVid) {
        setError(`${f.name} is not an image or video.`);
        continue;
      }
      if (isImg && f.size > MAX_IMAGE_BYTES) {
        setError(`${f.name} is over ${MAX_IMAGE_MB} MB.`);
        continue;
      }
      if (isVid && f.size > MAX_VIDEO_BYTES) {
        setError(`${f.name} is over ${MAX_VIDEO_MB} MB.`);
        continue;
      }
      valid.push(f);
    }
    if (valid.length === 0) return;

    const entries: UploadedItem[] = valid.map((f) => ({
      file: f,
      localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      previewUrl: URL.createObjectURL(f),
      name: f.name,
      kind: f.type.startsWith('video/') ? 'VIDEO' : 'IMAGE',
      progress: 0,
    }));
    setItems((prev) => [...prev, ...entries]);

    await runUploads(entries);
  }

  async function runUploads(batch: UploadedItem[]) {
    const patch = (entry: UploadedItem, update: Partial<UploadedItem>) =>
      setItems((prev) => prev.map((x) => (x.localId === entry.localId ? { ...x, ...update } : x)));
    await uploadBatch(
      batch,
      () => signVisitMediaUpload(leadId),
      async (entry, ticket) => {
        const media = await uploadMediaToTicket(ticket, entry.file, (progress) =>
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
        URL.revokeObjectURL(target.previewUrl);
        if (target.media) deleteUpload(target.media.publicId);
      }
      return prev.filter((i) => i.localId !== localId);
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (uploading || failed.length) return;
    const uploaded = items.flatMap((i) => (i.media ? [i.media] : []));
    if (!note.trim() && uploaded.length === 0) {
      setError('Add a note or at least one photo/video.');
      return;
    }
    setError(null);
    record.mutate(
      {
        ...(coords ? coords : {}),
        purpose,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(uploaded.length > 0 ? { media: uploaded } : {}),
      },
      {
        onSuccess: () => {
          toast.success('Visit logged');
          for (const i of items) URL.revokeObjectURL(i.previewUrl);
          setNote('');
          setCoords(null);
          setItems([]);
          setError(null);
          onOpenChange(false);
        },
        onError: (er) =>
          setError(er instanceof ApiError ? er.message : 'Could not save visit. Try again.'),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Log measurement / site visit</DialogTitle>
            <DialogDescription>
              Add site notes along with measurement photos and walkthrough videos (up to{' '}
              {VISIT_MAX_MEDIA} files).
            </DialogDescription>
          </DialogHeader>

          {error && (
            <p role="alert" className="bg-danger-soft text-danger rounded-md p-2.5 text-xs">
              {error}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="visit-purpose">Purpose</Label>
            <Select value={purpose} onValueChange={(v) => setPurpose(v as VisitPurpose)}>
              <SelectTrigger id="visit-purpose" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VISIT_PURPOSES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {VISIT_PURPOSE_LABEL[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {purpose === 'MEASUREMENT' && (
              <p className="text-muted-foreground text-xs">
                Saving moves the lead to Measurement done.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="visit-note">Visit / measurement notes</Label>
            <Textarea
              id="visit-note"
              rows={3}
              maxLength={1000}
              placeholder="e.g. L-shaped kitchen 10x8 ft, chimney outlet on east wall, client prefers matte acrylic..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Photos & videos</Label>
              <span className="text-muted-foreground text-xs">
                {items.length}/{VISIT_MAX_MEDIA}
              </span>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*"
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
              disabled={uploading || record.isPending || items.length >= VISIT_MAX_MEDIA}
              onClick={() => fileRef.current?.click()}
            >
              <ImagePlus /> Add photos or videos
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
                    {item.kind === 'VIDEO' ? (
                      <video src={item.previewUrl} muted className="size-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="size-full object-cover"
                      />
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
                      disabled={(!item.media && !item.error) || record.isPending}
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

          <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
            <span className="text-muted-foreground flex items-center gap-1.5">
              <MapPin className="size-3.5" aria-hidden />
              {coords
                ? `GPS captured (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`
                : 'GPS location (optional)'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={locating}
              onClick={captureLocation}
            >
              {locating ? 'Locating…' : coords ? 'Update GPS' : 'Capture GPS'}
            </Button>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={record.isPending || uploading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={record.isPending || uploading || failed.length > 0}>
              {record.isPending ? 'Saving…' : uploading ? 'Uploading…' : 'Save visit'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
