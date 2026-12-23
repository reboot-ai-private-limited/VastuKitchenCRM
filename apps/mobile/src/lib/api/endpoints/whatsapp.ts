import type {
  AssignOptionsDto,
  PaginatedDto,
  SendWhatsappTemplateBodyDto,
  SendWhatsappMessageResultDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
  WhatsappTemplateDto,
} from '@vastu/contracts';
import type { ImageSource } from 'expo-image';
import { ensureAccessToken, request } from '@/lib/api/client';
import { API_URL } from '@/lib/config';

/** Approved WhatsApp templates (brochures, quotation documents). Needs the WhatsApp section. */
export const listWhatsappTemplates = (signal?: AbortSignal) =>
  request<WhatsappTemplateDto[]>('GET', '/whatsapp/templates', undefined, { signal });

/** Authenticated image source for `GET /whatsapp/templates/:id/header` (stored cover preview). */
export async function getTemplateHeaderImageSource(templateId: string): Promise<ImageSource | null> {
  if (!API_URL) return null;
  const token = await ensureAccessToken();
  if (!token) return null;
  return {
    uri: `${API_URL}/whatsapp/templates/${encodeURIComponent(templateId)}/header`,
    headers: {
      'X-Client': 'mobile',
      Authorization: `Bearer ${token}`,
    },
  };
}

export type WhatsappInboxQuery = {
  page: number;
  search?: string;
  status?: 'OPEN' | 'RESOLVED' | 'ALL';
  /** Only matters to someone who sees the team's chats. */
  view?: 'mine' | 'all';
  /** A user id, `unassigned` or `unknown`. */
  owner?: string;
};

const qs = (params: Record<string, string | number | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

/** The chats this person may see. The server decides which: the same rules as the web inbox. */
export const listWhatsappConversations = (q: WhatsappInboxQuery, signal?: AbortSignal) =>
  request<PaginatedDto<WhatsappConversationDto>>(
    'GET',
    `/whatsapp/conversations${qs({
      page: q.page,
      pageSize: 30,
      search: q.search?.trim(),
      status: q.status,
      view: q.view,
      owner: q.owner,
    })}`,
    undefined,
    { signal },
  );

/** Newest first; `before` is the id of the oldest message already shown. */
export const listWhatsappMessages = (id: string, before?: string, signal?: AbortSignal) =>
  request<PaginatedDto<WhatsappMessageDto>>(
    'GET',
    `/whatsapp/conversations/${encodeURIComponent(id)}/messages${qs({ pageSize: 50, before })}`,
    undefined,
    { signal },
  );

export const markWhatsappRead = (id: string, lastReadMessageId?: string) =>
  request<unknown>('POST', `/whatsapp/conversations/${encodeURIComponent(id)}/read`, {
    lastReadMessageId,
  });

export const sendWhatsappMessage = (id: string, text: string, clientRequestId: string) =>
  request<SendWhatsappMessageResultDto>(
    'POST',
    `/whatsapp/conversations/${encodeURIComponent(id)}/messages`,
    { text, clientRequestId },
  );

/** The chat room for a number, made if there is none yet. Sends nothing. */
export const openWhatsappChat = (body: { phone: string; name?: string }) =>
  request<WhatsappConversationDto>('POST', '/whatsapp/conversations/open', body);

export const getWhatsappConversation = (id: string, signal?: AbortSignal) =>
  request<WhatsappConversationDto>(
    'GET',
    `/whatsapp/conversations/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );

export const sendWhatsappTemplate = (id: string, body: SendWhatsappTemplateBodyDto) =>
  request<SendWhatsappMessageResultDto>(
    'POST',
    `/whatsapp/conversations/${encodeURIComponent(id)}/template-messages`,
    body,
  );

/** Who the chats can be filtered by (the Sales people, and whether unassigned ones are the reader's). */
export const getWhatsappOwnerOptions = (signal?: AbortSignal) =>
  request<AssignOptionsDto>('GET', '/leads/assign-options', undefined, { signal });

/** Authenticated source for a customer's photo (`GET /whatsapp/messages/:id/media`). */
export async function getWhatsappMediaSource(messageId: string): Promise<ImageSource | null> {
  if (!API_URL) return null;
  const token = await ensureAccessToken();
  if (!token) return null;
  return {
    uri: `${API_URL}/whatsapp/messages/${encodeURIComponent(messageId)}/media`,
    headers: { 'X-Client': 'mobile', Authorization: `Bearer ${token}` },
  };
}
