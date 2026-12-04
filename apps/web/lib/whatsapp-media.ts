import { isSafeInlineMediaType, safeMediaContentType } from '@vastu/contracts';

/**
 * Customer attachments are untrusted. A `blob:` URL shares this app's origin, so an SVG or HTML
 * file opened from one could run script as the signed-in staff member. Re-wrap the bytes with an
 * allowlisted type (or an opaque binary type) before a URL is ever made.
 */
export function toSafeBlob(blob: Blob): Blob {
  return new Blob([blob], { type: safeMediaContentType(blob.type) });
}

/** True when the blob may be rendered by an `<img>`, `<audio>`, `<video>` or opened as itself. */
export function isRenderableBlob(blob: Pick<Blob, 'type'>): boolean {
  return isSafeInlineMediaType(blob.type);
}

export interface WhatsappMediaObject {
  url: string;
  /** Allowlisted type, or `application/octet-stream` when the file must only be downloaded. */
  type: string;
}

/** Starts a download without navigating anywhere (never opens the blob in a tab). */
export function downloadBlobUrl(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
