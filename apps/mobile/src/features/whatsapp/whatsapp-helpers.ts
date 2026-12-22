/** Pure helpers for the WhatsApp inbox. No React. */
import type {
  WhatsappConversationDto,
  WhatsappDeliveryStatus,
  WhatsappMessageDto,
  WhatsappMessageType,
} from '@vastu/contracts';

const TYPE_LABEL: Record<Exclude<WhatsappMessageType, 'text'>, string> = {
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

/** One line for a chat row: the text, or `[Image]` and the like. */
export function previewText(type: WhatsappMessageType | null, text: string | null): string {
  const trimmed = text?.trim() ?? '';
  if (!type || type === 'text') return trimmed || 'No messages yet';
  const label = TYPE_LABEL[type];
  return trimmed ? `[${label}] ${trimmed}` : `[${label}]`;
}

/** What a bubble shows. Media the app cannot show says what it is. */
export function bubbleText(m: WhatsappMessageDto): string {
  if (m.type === 'template') return m.text?.trim() || `Template: ${m.templateName ?? ''}`.trim();
  return m.type === 'text' ? (m.text ?? '') : previewText(m.type, m.text);
}

/** A name for the chat: the saved name, the lead, the number. */
export function chatTitle(c: WhatsappConversationDto): string {
  return c.leadName?.trim() || c.customerName?.trim() || c.customerPhone || c.customerAddress;
}

export const STATUS_TEXT: Record<WhatsappDeliveryStatus, string> = {
  pending: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
  uncertain: 'Not sure it was sent',
};

/** Oldest first, no repeats: the API sends newest first, page by page. */
export function chatOrder(pages: WhatsappMessageDto[][]): WhatsappMessageDto[] {
  const seen = new Set<string>();
  const all: WhatsappMessageDto[] = [];
  for (const page of pages)
    for (const m of page) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      all.push(m);
    }
  return all.sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));
}

/** True when the two ISO times fall on different calendar days (IST). */
export function newDay(a: string | undefined, b: string): boolean {
  if (!a) return true;
  const day = (iso: string) => new Date(new Date(iso).getTime() + 19_800_000).toISOString().slice(0, 10);
  return day(a) !== day(b);
}

export const newRequestId = (): string =>
  `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Who sees the team's chats: the Admin and the Sales team lead (the server applies the settings). */
export const seesTeamChats = (role: string | undefined, isLead: boolean | undefined): boolean =>
  role === 'ADMIN' || (role === 'SALES' && isLead === true);
