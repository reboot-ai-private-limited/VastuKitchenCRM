import type {
  WhatsappDeliveryStatus,
  WhatsappMessageDto,
  WhatsappMessageType,
} from '@vastu/contracts';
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
    return <CheckCheck className={cn(cls, 'text-[#53bdeb]')} aria-label="Read" />;
  if (status === 'delivered')
    return <CheckCheck className={cn(cls, 'text-[#667781]')} aria-label="Delivered" />;
  if (status === 'sent') return <Check className={cn(cls, 'text-[#667781]')} aria-label="Sent" />;
  if (status === 'failed')
    return <AlertCircle className={cn(cls, 'text-destructive')} aria-label="Failed" />;
  if (status === 'uncertain')
    return <AlertCircle className={cn(cls, 'text-amber-600')} aria-label="Status uncertain" />;
  return <Clock className={cn(cls, 'text-[#667781]')} aria-label="Sending" />;
}

/** "Today", "Yesterday", a weekday within the last week, otherwise the date. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** True when the two ISO times fall on different calendar days (a day separator goes between). */
export function isNewDay(prevIso: string | null, iso: string): boolean {
  if (!prevIso) return true;
  return new Date(prevIso).toDateString() !== new Date(iso).toDateString();
}

/**
 * The letter shown in a chat's avatar: the first letter of the saved name, or `null` when only a
 * phone number is known (then WhatsApp's blank default avatar is shown).
 */
export function avatarInitial(name: string | null | undefined): string | null {
  const first = name?.trim().match(/[\p{L}\p{N}]/u)?.[0];
  if (!first) return null;
  // A "name" that is really a phone number gets the blank avatar too.
  if (/^[+0-9][0-9\s()+-]*$/.test(name!.trim())) return null;
  return first.toUpperCase();
}

/** Chat-list time like WhatsApp: the time today, "Yesterday", else the date. */
export function listTimeLabel(iso: string, now: Date = new Date()): string {
  const label = dayLabel(iso, now);
  if (label === 'Today') return timeOf(iso);
  if (label === 'Yesterday') return label;
  return new Date(iso).toLocaleDateString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function DaySeparator({ label }: { label: string }) {
  return (
    <div className="flex justify-center py-1">
      <span className="rounded-lg bg-white/90 px-3 py-1 text-[0.6875rem] font-medium text-[#54656f] shadow-sm">
        {label}
      </span>
    </div>
  );
}

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/**
 * WhatsApp-style bubble: green for ours, white for theirs, a small tail on the first bubble of a
 * run, time and ticks tucked into the bottom-right corner.
 */
export function MessageBubble({
  message,
  tail = true,
}: {
  message: WhatsappMessageDto;
  /** First bubble of a run from the same side: gets the pointed corner and the tail. */
  tail?: boolean;
}) {
  const mine = message.direction === 'OUTBOUND';
  const hasMedia = message.mediaAvailable;
  // The attachment itself replaces the "[Image]" label; only a caption remains as text.
  const body = hasMedia
    ? (message.text?.trim() ?? '')
    : message.type === 'template'
      ? (message.text?.trim() ?? '') || `Template: ${message.templateName ?? ''}`
      : formatMessagePreview(message.type, message.text);

  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start', tail ? 'mt-1.5' : 'mt-0.5')}>
      <div
        className={cn(
          'relative min-w-0 max-w-[85%] rounded-lg px-2.5 py-1.5 text-[0.8875rem] leading-[1.1875rem] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] sm:max-w-[min(70%,36rem)]',
          mine ? 'bg-[#d9fdd3]' : 'bg-white',
          tail && (mine ? 'rounded-tr-none' : 'rounded-tl-none'),
        )}
      >
        {tail && (
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-0 h-0 w-0',
              mine
                ? '-right-2 border-t-[10px] border-l-[8px] border-t-[#d9fdd3] border-l-transparent'
                : '-left-2 border-t-[10px] border-r-[8px] border-t-white border-r-transparent',
            )}
          />
        )}
        {message.type === 'template' && (
          <span className="mb-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-[#00a884]">
            Template{message.templateName ? ` · ${message.templateName}` : ''}
          </span>
        )}
        {hasMedia && (
          <div className="mb-1">
            <MediaAttachment message={message} />
          </div>
        )}
        {body && <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</span>}
        <span className="float-right mt-2 ml-3 inline-flex items-center gap-1 text-[0.6875rem] leading-none text-[#667781]">
          {timeOf(message.timestamp)}
          {mine && <Ticks status={message.status} />}
        </span>
        {mine && message.status === 'failed' && (
          <p className="text-destructive clear-both pt-1 text-[0.6875rem]">
            {message.errorMessage ?? 'Failed to send.'}
          </p>
        )}
        {mine && message.status === 'uncertain' && (
          <p className="clear-both pt-1 text-[0.6875rem] text-amber-700">
            {message.errorMessage ?? 'Status unconfirmed — check before resending.'}
          </p>
        )}
      </div>
    </div>
  );
}
