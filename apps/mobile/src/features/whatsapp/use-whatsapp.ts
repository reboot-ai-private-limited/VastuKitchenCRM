import type { SendWhatsappTemplateBodyDto } from '@vastu/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getWhatsappConversation,
  getWhatsappOwnerOptions,
  listWhatsappConversations,
  listWhatsappMessages,
  markWhatsappRead,
  sendWhatsappMessage,
  sendWhatsappTemplate,
  type WhatsappInboxQuery,
} from '@/lib/api/endpoints/whatsapp';

/** The phone has no live stream: the list and an open chat are refreshed every few seconds. */
const LIST_POLL_MS = 15_000;
const CHAT_POLL_MS = 6_000;

export const useWhatsappChats = (q: Omit<WhatsappInboxQuery, 'page'>) =>
  useInfiniteQuery({
    queryKey: ['whatsapp', 'conversations', q],
    queryFn: ({ pageParam, signal }) => listWhatsappConversations({ ...q, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    refetchInterval: LIST_POLL_MS,
    select: (d) => {
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((c) => !seen.has(c.id) && seen.add(c.id));
    },
  });

export const useWhatsappOwnerOptions = (enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'assign-options'],
    queryFn: ({ signal }) => getWhatsappOwnerOptions(signal),
    enabled,
    staleTime: 60_000,
  });

/** Pages of messages, the latest page first; `fetchNextPage` loads older ones. */
export const useWhatsappMessages = (id: string) =>
  useInfiniteQuery({
    queryKey: ['whatsapp', 'messages', id],
    queryFn: ({ pageParam, signal }) => listWhatsappMessages(id, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    // Each page is oldest first; a full page means there are older messages before its first one.
    getNextPageParam: (last) => (last.items.length >= 50 ? last.items[0]?.id : undefined),
    refetchInterval: CHAT_POLL_MS,
  });

export function useMarkWhatsappRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, lastReadMessageId }: { id: string; lastReadMessageId?: string }) =>
      markWhatsappRead(id, lastReadMessageId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] }),
  });
}

export function useSendWhatsapp(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ text, requestId }: { text: string; requestId: string }) =>
      sendWhatsappMessage(id, text, requestId),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['whatsapp', 'messages', id] });
      void qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}

/** One chat's own row (name, number, reply window). */
export const useWhatsappChat = (id: string) =>
  useQuery({
    queryKey: ['whatsapp', 'conversation', id],
    queryFn: ({ signal }) => getWhatsappConversation(id, signal),
    refetchInterval: CHAT_POLL_MS,
  });

export function useSendWhatsappTemplate(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SendWhatsappTemplateBodyDto) => sendWhatsappTemplate(id, body),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['whatsapp', 'messages', id] });
      void qc.invalidateQueries({ queryKey: ['whatsapp', 'conversations'] });
    },
  });
}
