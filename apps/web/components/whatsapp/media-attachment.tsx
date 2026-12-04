'use client';

import type { WhatsappMessageDto } from '@vastu/contracts';
import { FileText, ImageOff, Loader2, Play } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import { useWhatsappMedia } from '@/lib/api/whatsapp';
import { downloadBlobUrl, isRenderableBlob } from '@/lib/whatsapp-media';

/** Why an attachment cannot be shown, in words staff can act on. */
export function mediaErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 410) return 'This attachment is no longer available.';
    if (err.status === 413) return 'This file is too large to load yet. Try again shortly.';
    if (err.status === 503) return 'WhatsApp access needs to be reconnected by an admin.';
    if (err.status === 404) return 'Attachment not found.';
  }
  return 'The attachment could not be loaded.';
}

function Unavailable({ text }: { text: string }) {
  return (
    <span className="text-muted-foreground flex items-center gap-2 py-1 text-xs">
      <ImageOff className="size-4 shrink-0" aria-hidden="true" />
      {text}
    </span>
  );
}

/** Shows a customer's image, sticker, voice note, video or document. Heavy files load on demand. */
export function MediaAttachment({ message }: { message: WhatsappMessageDto }) {
  const auto = message.type === 'image' || message.type === 'sticker';
  const [requested, setRequested] = useState(auto);
  const media = useWhatsappMedia(message.id, message.mediaAvailable && requested);

  if (!message.mediaAvailable) return null;
  if (media.isError) return <Unavailable text={mediaErrorText(media.error)} />;

  if (!requested || media.isLoading || !media.data) {
    if (requested) {
      return (
        <span className="text-muted-foreground flex items-center gap-2 py-1 text-xs">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading attachment…
        </span>
      );
    }
    const label =
      message.type === 'audio'
        ? 'Play voice message'
        : message.type === 'video'
          ? 'Load video'
          : (message.mediaFilename ?? 'Open document');
    return (
      <button
        type="button"
        onClick={() => setRequested(true)}
        className="hover:bg-muted flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
      >
        {message.type === 'document' ? (
          <FileText className="size-4" aria-hidden="true" />
        ) : (
          <Play className="size-4" aria-hidden="true" />
        )}
        {label}
      </button>
    );
  }

  const { url, type } = media.data;
  const safe = isRenderableBlob({ type });
  const fallbackName = message.mediaFilename ?? 'attachment';
  // An allowlisted raster image only; anything else (e.g. SVG/HTML) can only be downloaded.
  if (
    safe &&
    type.startsWith('image/') &&
    (message.type === 'image' || message.type === 'sticker')
  ) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open image">
        {/* eslint-disable-next-line @next/next/no-img-element -- a blob: URL, not optimisable */}
        <img
          src={url}
          alt={message.type === 'sticker' ? 'Sticker' : 'Photo from customer'}
          className="max-h-72 max-w-full rounded-lg object-contain"
        />
      </a>
    );
  }
  if (safe && type.startsWith('audio/') && message.type === 'audio') {
    return <audio controls src={url} className="max-w-full" aria-label="Voice message" />;
  }
  if (safe && type.startsWith('video/') && message.type === 'video') {
    return <video controls src={url} className="max-h-72 max-w-full rounded-lg" />;
  }
  // Documents (and anything not safely renderable) download from a click; the blob is never
  // opened in a tab, so it cannot run in this app's origin.
  return (
    <button
      type="button"
      onClick={() => downloadBlobUrl(url, fallbackName)}
      className="hover:bg-muted flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
    >
      <FileText className="size-4" aria-hidden="true" />
      {message.mediaFilename ?? 'Download attachment'}
    </button>
  );
}
