import type { QueryClient } from '@tanstack/react-query';
import type { AssistantConversationListDto } from '@vastu/contracts';

export function removeUnavailableConversation(queryClient: QueryClient, conversationId: string) {
  queryClient.setQueryData<AssistantConversationListDto>(['assistant', 'conversations'], (old) =>
    old ? { ...old, items: old.items.filter((item) => item.id !== conversationId) } : old,
  );
}
