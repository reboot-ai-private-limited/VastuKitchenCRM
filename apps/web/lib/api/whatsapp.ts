'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MarkWhatsappReadResultDto,
  PaginatedDto,
  SendWhatsappMessageResultDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
} from '@vastu/contracts';
import { api } from './client';

export const WHATSAPP_CONVERSATIONS_PAGE_SIZE = 30;
export const WHATSAPP_MESSAGES_PAGE_SIZE = 50;
export const WHATSAPP_CONVERSATIONS_POLL_MS = 5_000;
export const WHATSAPP_MESSAGES_POLL_MS = 4_000;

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
    (a, b) =>
      Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id),
  );
}

export const useWhatsappConversations = (search: string, page = 1) =>
  useQuery({
    queryKey: ['whatsapp', 'conversations', search.trim(), page],
    refetchInterval: WHATSAPP_CONVERSATIONS_POLL_MS,
    refetchIntervalInBackground: false,
    queryFn: ({ signal }) =>
      api<PaginatedDto<WhatsappConversationDto>>('/whatsapp/conversations', {
        query: {
          page,
          pageSize: WHATSAPP_CONVERSATIONS_PAGE_SIZE,
          search: search.trim() || undefined,
        },
        signal,
      }),
  });

export const useWhatsappMessages = (conversationId: string | null) =>
  useQuery({
    queryKey: ['whatsapp', 'messages', conversationId],
    enabled: Boolean(conversationId),
    refetchInterval: conversationId ? WHATSAPP_MESSAGES_POLL_MS : false,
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
