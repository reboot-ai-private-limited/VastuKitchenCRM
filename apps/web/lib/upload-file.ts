import type { UploadTicketDto } from '@vastu/contracts';
import { ticketForm, ticketResponse } from './upload';

/** What storage answered for a document (`auto/upload`): the id and size we register with the API. */
export interface UploadedFile {
  publicId: string;
  bytes: number;
  /** How storage holds it: a PDF is an `image` asset, a Word file `raw`. Sent on to the API. */
  resourceType?: 'image' | 'raw';
}

/**
 * Sends one document to storage with a presigned ticket. `fields` first,
 * then the file. Like lib/upload.ts but for documents: no width/height, and `bytes` falls back to the
 * file's own size because raw uploads may omit it.
 */
export function uploadFileToTicket(
  ticket: UploadTicketDto,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const form = ticketForm(ticket, file);
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let reason = 'The file couldn’t be uploaded. Try again.';
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            message?: string;
            error?: { message?: string };
          };
          const msg = parsed.error?.message || parsed.message;
          if (msg) reason = msg;
        } catch {
          /* not JSON */
        }
        return reject(new Error(reason));
      }
      try {
        const r = ticketResponse(ticket, file) as {
          public_id: string;
          bytes?: number;
          resource_type?: string;
        };
        resolve({
          publicId: r.public_id,
          bytes: r.bytes && r.bytes > 0 ? r.bytes : file.size,
          ...(r.resource_type === 'image' || r.resource_type === 'raw'
            ? { resourceType: r.resource_type }
            : {}),
        });
      } catch {
        reject(new Error('The file couldn’t be uploaded. Try again.'));
      }
    };
    xhr.open('POST', ticket.url);
    xhr.send(form);
  });
}
