import type { ImageInputDto, UploadTicketDto } from '@vastu/contracts';
import { MAX_IMAGES_PER_COMMENT, MAX_IMAGES_PER_POST, MAX_MEDIA_PER_VISIT } from '@vastu/contracts';
import { api } from './api/client';

function positiveEnv(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const MAX_IMAGE_MB = positiveEnv(process.env.NEXT_PUBLIC_MAX_IMAGE_MB, 10);
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;
export const MAX_VIDEO_MB = positiveEnv(process.env.NEXT_PUBLIC_MAX_VIDEO_MB, 60);
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;
export const VISIT_MAX_MEDIA = Math.floor(
  positiveEnv(process.env.NEXT_PUBLIC_VISIT_MAX_MEDIA, MAX_MEDIA_PER_VISIT),
);
export { MAX_IMAGES_PER_COMMENT, MAX_IMAGES_PER_POST };

/**
 * S3 answers a successful upload with an empty 204, so what the old provider reported in its JSON
 * (`public_id`, size, type) is rebuilt here: the id comes from the ticket, the rest from the file.
 */
export function ticketResponse(
  ticket: UploadTicketDto,
  file: Pick<File, 'type' | 'size'>,
): { public_id: string; bytes: number; resource_type: 'image' | 'video' | 'raw' } {
  if (!ticket.publicId) throw new Error('The upload ticket has no file id.');
  return {
    public_id: ticket.publicId,
    bytes: file.size,
    resource_type: file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : 'raw',
  };
}

/** The form S3 expects: the ticket's fields, then the file's own type (the policy checks it), then the file. */
export function ticketForm(ticket: UploadTicketDto, file: File): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
  form.append('Content-Type', file.type || 'application/octet-stream');
  form.append(ticket.fileField, file);
  return form;
}

/** Why a file can't be attached, or null if it can. Checked before any upload starts. */
export function imageProblem(file: Pick<File, 'type' | 'size' | 'name'>): string | null {
  if (!file.type.startsWith('image/')) return `${file.name} isn’t a photo.`;
  if (file.size > MAX_IMAGE_BYTES) return `${file.name} is over ${MAX_IMAGE_MB} MB.`;
  return null;
}

/**
 * Sends one file straight to S3 using a presigned ticket.
 * `fields` go first, exactly as given, then the file. XMLHttpRequest because `fetch` has no upload progress.
 */
export function uploadToTicket(
  ticket: UploadTicketDto,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<ImageInputDto> {
  return new Promise((resolve, reject) => {
    const form = ticketForm(ticket, file);
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let reason = 'The photo couldn’t be uploaded. Try again.';
        try {
          const j = JSON.parse(xhr.responseText) as {
            message?: string;
            error?: { message?: string };
          };
          reason = j.message ?? j.error?.message ?? reason;
        } catch {
          /* not JSON */
        }
        return reject(new Error(reason));
      }
      try {
        const r = ticketResponse(ticket, file) as {
          public_id: string;
          width?: number;
          height?: number;
          bytes?: number;
        };
        resolve({
          publicId: r.public_id,
          ...(r.width ? { width: r.width } : {}),
          ...(r.height ? { height: r.height } : {}),
          ...(r.bytes ? { bytes: r.bytes } : {}),
        });
      } catch {
        reject(new Error('The photo couldn’t be uploaded. Try again.'));
      }
    };
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.open('POST', ticket.url);
    xhr.send(form);
  });
}

/** Removes an uploaded file that was never attached to anything. Best effort: failures are ignored. */
export function deleteUpload(publicId: string): void {
  void api('/uploads', { method: 'DELETE', query: { publicId } }).catch(() => undefined);
}
