'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MarkWhatsappReadResultDto,
  PaginatedDto,
  SendWhatsappMessageResultDto,
  StartWhatsappConversationResultDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
  WhatsappStreamEventDto,
  WhatsappTemplateDto,
} from '@vastu/contracts';
import { toSafeBlob, type WhatsappMediaObject } from '../whatsapp-media';
import { api, apiBlob } from './client';

export const WHATSAPP_CONVERSATIONS_PAGE_SIZE = 30;
export const WHATSAPP_MESSAGES_PAGE_SIZE = 50;
export const WHATSAPP_CONVERSATIONS_POLL_MS = 5_000;
export const WHATSAPP_MESSAGES_POLL_MS = 4_000;
/** While the live stream is connected a slow poll remains as a safety net. */
export const WHATSAPP_LIVE_SAFETY_POLL_MS = 60_000;

export type WhatsappStatusFilter = 'OPEN' | 'RESOLVED' | 'ALL';

export interface WhatsappOwnerFilter {
  view?: 'mine' | 'all' | undefined;
  /** A user id, `unassigned` or `unknown`. */
  owner?: string | undefined;
}

export const pollInterval = (live: boolean, normalMs: number): number =>
  live ? WHATSAPP_LIVE_SAFETY_POLL_MS : normalMs;

/** Which cached queries a stream event makes stale. */
export function queryKeysForStreamEvent(
  event: Pick<WhatsappStreamEventDto, 'type' | 'conversationId'>,
): Array<readonly unknown[]> {
  const keys: Array<readonly unknown[]> = [['whatsapp', 'conversations']];
  if (event.type === 'message.created' || event.type === 'message.status') {
    keys.push(['whatsapp', 'messages', event.conversationId]);
  }
  return keys;
}

/**
 * Merges message pages without gaps or duplicates. Later entries overwrite earlier ones with the
 * same `id` (so fresh receipt statuses win), and results are sorted chronologically.
 */
export function mergeWhatsappMessages(
  existing: WhatsappMessageDto[],
  incoming: WhatsappMessageDto[],
): WhatsappMessageDto[] {
  const byId = new Map<string, WhatsappMessageDto>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id),
  );
}

export const useWhatsappConversations = (
  search: string,
  status: WhatsappStatusFilter = 'OPEN',
  live = false,
  filter: WhatsappOwnerFilter = {},
  page = 1,
) =>
  useQuery({
    queryKey: ['whatsapp', 'conversations', search.trim(), status, filter, page],
    refetchInterval: pollInterval(live, WHATSAPP_CONVERSATIONS_POLL_MS),
    refetchIntervalInBackground: false,
    queryFn: ({ signal }) =>
      api<PaginatedDto<WhatsappConversationDto>>('/whatsapp/conversations', {
        query: {
          page,
          pageSize: WHATSAPP_CONVERSATIONS_PAGE_SIZE,
          search: search.trim() || undefined,
          status,
          view: filter.view,
          owner: filter.owner,
        },
        signal,
      }),
  });

export const useWhatsappMessages = (conversationId: string | null, live = false) =>
  useQuery({
    queryKey: ['whatsapp', 'messages', conversationId],
    enabled: Boolean(conversationId),
    refetchInterval: conversationId ? pollInterval(live, WHATSAPP_MESSAGES_POLL_MS) : false,
    refetchIntervalInBackground: false,
    queryFn: ({ signal }) =>
      api<PaginatedDto<WhatsappMessageDto>>(
        `/whatsapp/conversations/${encodeURIComponent(conversationId!)}/messages`,
        {
          query: {
            page: 1,
            pageSize: WHATSAPP_MESSAGES_PAGE_SIZE,
          },
          signal,
        },
      ),
  });

export function fetchOlderWhatsappMessages(
  conversationId: string,
  beforeMessageId: string,
): Promise<PaginatedDto<WhatsappMessageDto>> {
  return api<PaginatedDto<WhatsappMessageDto>>(
    `/whatsapp/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      query: {
        pageSize: WHATSAPP_MESSAGES_PAGE_SIZE,
        before: beforeMessageId,
      },
    },
  );
}

export const useMarkWhatsappRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      conversationId,
      lastReadMessageId,
    }: {
      conversationId: string;
      lastReadMessageId?: string;
    }) =>
      api<MarkWhatsappReadResultDto>(
        `/whatsapp/conversations/${encodeURIComponent(conversationId)}/read`,
        {
          method: 'POST',
          body: lastReadMessageId ? { lastReadMessageId } : {},
        },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
};

export const useSendWhatsappMessage = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      conversationId,
      text,
      clientRequestId,
    }: {
      conversationId: string;
      text: string;
      clientRequestId: string;
    }) =>
      api<SendWhatsappMessageResultDto>(
        `/whatsapp/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: 'POST',
          body: { text, clientRequestId },
        },
      ),
    onSettled: (_data, _err, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'messages', vars.conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
};

export const useWhatsappTemplates = (enabled: boolean) =>
  useQuery({
    queryKey: ['whatsapp', 'templates'],
    enabled,
    staleTime: 60_000,
    queryFn: ({ signal }) => api<WhatsappTemplateDto[]>('/whatsapp/templates', { signal }),
  });

/**
 * The stored header picture of a template, for the live preview. The browser cannot send the bearer
 * header from an <img>, so it is downloaded as a blob. Templates without a stored file use WhatsApp's
 * own sample picture when it gave one.
 */
export const useTemplateHeaderImage = (template: WhatsappTemplateDto | null) =>
  useQuery({
    queryKey: ['whatsapp', 'template-header', template?.id ?? ''],
    enabled: template?.headerMedia?.format === 'IMAGE' && template.headerMedia.hasPreview,
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
    queryFn: async (): Promise<string> => {
      const blob = toSafeBlob(
        await apiBlob(`/whatsapp/templates/${encodeURIComponent(template!.id)}/header`),
      );
      return URL.createObjectURL(blob);
    },
  });

export interface SendTemplateVars {
  templateId: string;
  variables: Record<string, string>;
  headerMediaLink?: string | undefined;
  clientRequestId: string;
}

export const useSendWhatsappTemplate = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ conversationId, ...body }: SendTemplateVars & { conversationId: string }) =>
      api<SendWhatsappMessageResultDto>(
        `/whatsapp/conversations/${encodeURIComponent(conversationId)}/template-messages`,
        { method: 'POST', body },
      ),
    onSettled: (_d, _e, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'messages', vars.conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
};

export const useStartWhatsappConversation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SendTemplateVars & { phone: string; name?: string | undefined }) =>
      api<StartWhatsappConversationResultDto>('/whatsapp/conversations', {
        method: 'POST',
        body,
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
    },
  });
};

/** The chat room for a number, made if there is none yet. Sends nothing. */
export const useOpenWhatsappChat = () =>
  useMutation({
    mutationFn: (body: { phone: string; name?: string }) =>
      api<WhatsappConversationDto>('/whatsapp/conversations/open', { method: 'POST', body }),
  });

/** The conversation for a phone number, or `null`. Used by lead and customer pages. */
export const useWhatsappConversationByPhone = (phone: string | null | undefined) =>
  useQuery({
    queryKey: ['whatsapp', 'by-phone', phone ?? ''],
    enabled: Boolean(phone),
    staleTime: 30_000,
    retry: false,
    queryFn: ({ signal }) =>
      api<WhatsappConversationDto | null>('/whatsapp/conversations/by-phone', {
        query: { phone: phone ?? '' },
        signal,
      }),
  });

/**
 * Downloads a customer's attachment with the bearer header and returns an object URL for a blob
 * re-typed to an allowlisted (or opaque) type, because the file is untrusted.
 */
export const useWhatsappMedia = (messageId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['whatsapp', 'media', messageId],
    enabled,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<WhatsappMediaObject> => {
      const blob = toSafeBlob(
        await apiBlob(`/whatsapp/messages/${encodeURIComponent(messageId)}/media`),
      );
      return { url: URL.createObjectURL(blob), type: blob.type };
    },
  });
