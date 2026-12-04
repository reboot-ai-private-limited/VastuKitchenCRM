'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssistantApprovalDecisionResultDto,
  AssistantConversationDetailDto,
  AssistantConversationListDto,
  AssistantConversationSummaryDto,
  AssistantFeedbackRating,
  AssistantFormKind,
  AssistantFormSubmitResultDto,
  AssistantMessageFeedbackDto,
  AssistantStatusDto,
} from '@vastu/contracts';
import { ApiError, api } from './client';
import { removeUnavailableConversation } from '@/lib/assistant-conversation-cache';

export const useAssistantStatus = (enabled = true) =>
  useQuery({
    queryKey: ['assistant', 'status'],
    enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }): Promise<AssistantStatusDto | null> => {
      try {
        return await api<AssistantStatusDto>('/assistant/status', { signal });
      } catch (err) {
        if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
          return null;
        }
        throw err;
      }
    },
  });

export const useAssistantConversations = (enabled = true) =>
  useQuery({
    queryKey: ['assistant', 'conversations'],
    enabled,
    queryFn: ({ signal }) => api<AssistantConversationListDto>('/assistant/conversations', { signal }),
  });

export const useAssistantConversation = (conversationId: string | null) =>
  useQuery({
    queryKey: ['assistant', 'conversation', conversationId],
    enabled: Boolean(conversationId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 3,
    queryFn: ({ signal }) =>
      api<AssistantConversationDetailDto>(
        `/assistant/conversations/${encodeURIComponent(conversationId!)}`,
        { signal },
      ),
  });

export const useCreateAssistantConversation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title?: string) =>
      api<AssistantConversationSummaryDto>('/assistant/conversations', {
        method: 'POST',
        body: title ? { title } : {},
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    },
  });
};

export const useDeleteAssistantConversation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: string) =>
      api<{ deleted: true }>(`/assistant/conversations/${encodeURIComponent(conversationId)}`, {
        method: 'DELETE',
      }),
    onSuccess: (_result, conversationId) => {
      removeUnavailableConversation(queryClient, conversationId);
      queryClient.removeQueries({ queryKey: ['assistant', 'conversation', conversationId] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    },
  });
};

export const useSubmitAssistantFeedback = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      messageId,
      conversationId,
      rating,
      reason,
    }: {
      messageId: string;
      conversationId: string;
      rating: AssistantFeedbackRating;
      reason?: string;
    }) =>
      api<AssistantMessageFeedbackDto>(`/assistant/messages/${encodeURIComponent(messageId)}/feedback`, {
        method: 'POST',
        body: { rating, ...(reason ? { reason } : {}) },
      }).then((res) => ({ res, conversationId })),
    onSuccess: ({ conversationId }) => {
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation', conversationId] });
    },
  });
};

export const useConfirmAssistantApproval = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      approvalId,
      conversationId,
    }: {
      approvalId: string;
      conversationId: string;
    }) =>
      api<AssistantApprovalDecisionResultDto>(
        `/assistant/approvals/${encodeURIComponent(approvalId)}/confirm`,
        { method: 'POST', body: {} },
      ).then((res) => ({ res, conversationId })),
    onSettled: (_d, _e, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', vars.conversationId],
      });
    },
  });
};

export const useRejectAssistantApproval = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      approvalId,
      conversationId,
    }: {
      approvalId: string;
      conversationId: string;
    }) =>
      api<AssistantApprovalDecisionResultDto>(
        `/assistant/approvals/${encodeURIComponent(approvalId)}/reject`,
        { method: 'POST', body: {} },
      ).then((res) => ({ res, conversationId })),
    onSettled: (_d, _e, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', vars.conversationId],
      });
    },
  });
};

const FORM_QUERY_KEYS: Record<AssistantFormKind, readonly string[]> = {
  CREATE_LEAD: ['leads'],
  CREATE_PROJECT: ['projects'],
  RAISE_COMPLAINT: ['complaints'],
  CREATE_TODO: ['todos'],
  CREATE_CUSTOMER: ['customers'],
  CREATE_STOCK_ITEM: ['stocks'],
  CREATE_STAFF_DRAFT: ['users'],
};

export const useSubmitAssistantForm = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      messageId,
      formId,
      kind,
      conversationId,
      values,
    }: {
      messageId: string;
      formId: string;
      kind: AssistantFormKind;
      conversationId: string;
      values: Record<string, unknown>;
    }) =>
      api<AssistantFormSubmitResultDto>(
        `/assistant/messages/${encodeURIComponent(messageId)}/forms/${encodeURIComponent(formId)}/submit`,
        { method: 'POST', body: { values } },
      ).then((res) => ({ res, conversationId, kind })),
    onSuccess: ({ conversationId, kind }) => {
      void queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: FORM_QUERY_KEYS[kind] });
    },
  });
};

export const useCancelAssistantForm = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      messageId,
      formId,
      conversationId,
    }: {
      messageId: string;
      formId: string;
      conversationId: string;
    }) =>
      api<AssistantFormSubmitResultDto>(
        `/assistant/messages/${encodeURIComponent(messageId)}/forms/${encodeURIComponent(formId)}/cancel`,
        { method: 'POST', body: {} },
      ).then((res) => ({ res, conversationId })),
    onSettled: (_d, _e, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['assistant', 'conversation', vars.conversationId],
      });
    },
  });
};
