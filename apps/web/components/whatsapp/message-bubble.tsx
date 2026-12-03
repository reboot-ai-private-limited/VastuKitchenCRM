import type { WhatsappDeliveryStatus, WhatsappMessageDto, WhatsappMessageType } from '@vastu/contracts';
import { AlertCircle, Check, CheckCheck, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaAttachment } from './media-attachment';

const MEDIA_LABELS: Record<Exclude<WhatsappMessageType, 'text'>, string> = {
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  sticker: 'Sticker',
  location: 'Location',
  contacts: 'Contact',
  template: 'Template',
  unknown: 'Unsupported message',
};

export function formatMessagePreview(
  type: WhatsappMessageType | null,
  text: string | null,
): string {
  const trimmed = text?.trim() ?? '';
  if (!type || type === 'text') {
    return trimmed || 'No messages yet';
  }
  const label = MEDIA_LABELS[type];
  return trimmed ? `[${label}] ${trimmed}` : `[${label}]`;
}

/** WhatsApp tick marks: clock (pending), one tick (sent), two grey (delivered), two blue (read). */
export function Ticks({ status }: { status: WhatsappDeliveryStatus }) {
  const cls = 'size-3.5';
  if (status === 'read')
    return <CheckCheck className={cn(cls, 'text-sky-500')} aria-label="Read" />;
  if (status === 'delivered')
    return <CheckCheck className={cn(cls, 'text-muted-foreground')} aria-label="Delivered" />;
  if (status === 'sent')
    return <Check className={cn(cls, 'text-muted-foreground')} aria-label="Sent" />;
  if (status === 'failed')
    return <AlertCircle className={cn(cls, 'text-destructive')} aria-label="Failed" />;
  if (status === 'uncertain')
    return <AlertCircle className={cn(cls, 'text-amber-600')} aria-label="Status uncertain" />;
  return <Clock className={cn(cls, 'text-muted-foreground')} aria-label="Sending" />;
}

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function MessageBubble({ message }: { message: WhatsappMessageDto }) {
  const mine = message.direction === 'OUTBOUND';
  const hasMedia = message.mediaAvailable;
  // The attachment itself replaces the "[Image]" label; only a caption remains as text.
  const body = hasMedia
    ? (message.text?.trim() ?? '')
    : message.type === 'template'
      ? (message.text?.trim() ?? '') || `Template: ${message.templateName ?? ''}`
      : formatMessagePreview(message.type, message.text);

  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'min-w-0 max-w-[85%] rounded-xl border px-3 py-2 text-sm sm:max-w-[min(75%,38rem)]',
          mine
            ? 'rounded-br-sm border-primary/15 bg-primary-soft text-foreground'
            : 'rounded-bl-sm bg-background text-foreground',
        )}
      >
        {message.type === 'template' && (
          <span className="text-muted-foreground mb-1 block text-[10px] font-medium uppercase tracking-wide">
            Template{message.templateName ? ` · ${message.templateName}` : ''}
          </span>
        )}
        {hasMedia && (
          <div className="mb-1">
            <MediaAttachment message={message} />
          </div>
        )}
        {body && <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</span>}
        <span className="text-muted-foreground float-right mt-2 ml-3 inline-flex items-center gap-1 text-[11px] leading-none">
          {timeOf(message.timestamp)}
          {mine && <Ticks status={message.status} />}
        </span>
        {mine && message.status === 'failed' && (
          <p className="text-destructive clear-both pt-1 text-[11px]">
            {message.errorMessage ?? 'Failed to send.'}
          </p>
        )}
        {mine && message.status === 'uncertain' && (
          <p className="clear-both pt-1 text-[11px] text-amber-700">
            {message.errorMessage ?? 'Status unconfirmed — check before resending.'}
          </p>
        )}
      </div>
    </div>
  );
}
