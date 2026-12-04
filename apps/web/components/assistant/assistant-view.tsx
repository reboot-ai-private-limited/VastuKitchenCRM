'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Check,
  Clock,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { VaastuAgentIcon } from './vaastu-agent-icon';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAssistantConversation,
  useAssistantConversations,
  useAssistantStatus,
  useCreateAssistantConversation,
  useDeleteAssistantConversation,
} from '@/lib/api/assistant';
import {
  applyAssistantSseEvent,
  initialLiveTurnState,
  streamAssistantMessage,
  type LiveTurnState,
} from '@/lib/assistant-stream';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api/client';
import { removeUnavailableConversation } from '@/lib/assistant-conversation-cache';
import { AgentFormMessagePill, AgentFormPopup } from './agent-form-card';
import { AgentWelcome } from './agent-welcome';
import { ApprovalCard } from './approval-card';
import { AssistantAnswer } from './assistant-answer';
import { MessageCard } from './message-card';

export function AssistantView() {
  const queryClient = useQueryClient();
  const statusQuery = useAssistantStatus();
  const status = statusQuery.data;

  const conversationsQuery = useAssistantConversations(Boolean(status?.enabled));
  const conversations = conversationsQuery.data?.items ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileListOpen, setMobileListOpen] = useState(true);
  const [draft, setDraft] = useState('');
  const [pendingUserPrompt, setPendingUserPrompt] = useState<string | null>(null);
  const [liveTurn, setLiveTurn] = useState<LiveTurnState | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [minimizedForms, setMinimizedForms] = useState<Record<string, boolean>>({});
  const [forcedOpenFormId, setForcedOpenFormId] = useState<string | null>(null);

  const createConv = useCreateAssistantConversation();
  const deleteConv = useDeleteAssistantConversation();
  const detailQuery = useAssistantConversation(selectedId);
  const endRef = useRef<HTMLDivElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!selectedId && conversations.length > 0) {
      setSelectedId(conversations[0]!.id);
    }
  }, [conversations, selectedId]);

  useEffect(() => {
    if (!selectedId || !(detailQuery.error instanceof ApiError) || detailQuery.error.status !== 404) return;
    removeUnavailableConversation(queryClient, selectedId);
    setSelectedId(null);
    setSendError('This conversation is no longer available. Select another chat or start a new one.');
    void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
  }, [detailQuery.error, queryClient, selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detailQuery.data?.messages.length, liveTurn?.statusText, liveTurn?.actions.length]);

  const handleSend = async () => {
    const content = draft.trim();
    if (!content || !status?.configured || liveTurn) return;

    setSendError(null);
    setLiveTurn(initialLiveTurnState());
    setDraft('');

    try {
      let targetConvId = selectedId;
      if (!targetConvId) {
        const created = await createConv.mutateAsync(content.slice(0, 60));
        targetConvId = created.id;
        setSelectedId(targetConvId);
        setMobileListOpen(false);
      }

      setPendingUserPrompt(content);

      await streamAssistantMessage({
        conversationId: targetConvId,
        content,
        onEvent: (ev) => {
          setLiveTurn((prev) => applyAssistantSseEvent(prev ?? initialLiveTurnState(), ev));
        },
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation', targetConvId] }),
        queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] }),
      ]);
    } catch (err) {
      setSendError((err as Error).message || 'Could not reach Vaastu Agent. Please try again.');
      if (err instanceof ApiError && err.status === 404) setDraft(content);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation'] }),
        queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] }),
      ]);
    } finally {
      setPendingUserPrompt(null);
      setLiveTurn(null);
    }
  };

  if (statusQuery.isLoading) {
    return (
      <div
        className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]"
        role="status"
        aria-label="Loading Vaastu Agent"
      >
        <div className="bg-sidebar hidden space-y-3 border-r p-3 md:block">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-5/6" />
        </div>
        <div className="flex flex-col justify-between p-6">
          <div className="space-y-3">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-16 w-full max-w-md" />
          </div>
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  if (!status || !status.enabled) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <VaastuAgentIcon size={40} />
        <h1 className="text-xl font-semibold">Vaastu Agent is turned off</h1>
        <p className="text-muted-foreground max-w-sm text-sm">
          An admin can turn it on in Settings.
        </p>
      </div>
    );
  }

  const messages = detailQuery.data?.messages ?? [];
  const activeTitle = detailQuery.data?.conversation.title ?? 'Vaastu Agent';

  const activePopup = (() => {
    if (!selectedId) return null;
    if (forcedOpenFormId) {
      for (const m of messages) {
        const hit = m.formRequests?.find((f) => f.id === forcedOpenFormId && f.status === 'OPEN');
        if (hit) return { form: hit, messageId: m.id, conversationId: selectedId };
      }
      const liveHit = liveTurn?.forms.find(
        (f) => f.id === forcedOpenFormId && f.status === 'OPEN',
      );
      if (liveHit) {
        return { form: liveHit, messageId: liveTurn?.messageId ?? null, conversationId: selectedId };
      }
    }

    const liveOpen = liveTurn?.forms.find((f) => f.status === 'OPEN' && !minimizedForms[f.id]);
    if (liveOpen) {
      return { form: liveOpen, messageId: liveTurn?.messageId ?? null, conversationId: selectedId };
    }

    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    const latestOpen = lastAssistant?.formRequests?.find(
      (f) => f.status === 'OPEN' && !minimizedForms[f.id],
    );
    if (latestOpen && lastAssistant) {
      return { form: latestOpen, messageId: lastAssistant.id, conversationId: selectedId };
    }
    return null;
  })();

  return (
    <div className="grid h-full min-h-0 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside
        className={cn(
          'bg-sidebar flex h-full min-h-0 flex-col border-r',
          !mobileListOpen && 'hidden md:flex',
        )}
      >
        <div className="flex h-12 items-center justify-between border-b px-3">
          <span className="text-sm font-semibold">Chats</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={createConv.isPending || Boolean(liveTurn)}
            onClick={async () => {
              const created = await createConv.mutateAsync(undefined);
              setSelectedId(created.id);
              setMobileListOpen(false);
            }}
          >
            <Plus className="mr-1 size-4" aria-hidden />
            New chat
          </Button>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {conversations.length === 0 ? (
            <p className="text-muted-foreground px-2 py-6 text-xs">
              Your past chats will show up here.
            </p>
          ) : (
            conversations.map((c) => {
              const active = c.id === selectedId;
              return (
                <div
                  key={c.id}
                  className={cn(
                    'group flex h-9 items-center justify-between gap-1 rounded-md px-2.5 text-sm transition-colors',
                    active
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                      : 'text-sidebar-foreground hover:bg-primary-soft/60',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setMobileListOpen(false);
                    }}
                    className="min-w-0 flex-1 truncate text-left focus-visible:outline-none"
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${c.title}`}
                    onClick={async () => {
                      await deleteConv.mutateAsync(c.id);
                      if (selectedId === c.id) {
                        setSelectedId(null);
                      }
                    }}
                    className="text-muted-foreground hover:text-danger rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section
        className={cn(
          'bg-background relative flex h-full min-h-0 flex-col',
          mobileListOpen && selectedId && 'hidden md:flex',
        )}
      >
        <header className="flex h-12 items-center gap-2 border-b px-4">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Back to chats"
            onClick={() => setMobileListOpen(true)}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <VaastuAgentIcon size={24} />
          <h1 className="truncate text-sm font-semibold">{activeTitle}</h1>
        </header>

        {!status.configured && (
          <div
            role="status"
            className="bg-warning-soft text-warning border-b px-4 py-2.5 text-xs"
          >
            Vaastu Agent isn’t connected yet. Ask your admin to add the AI key on the server, then refresh this page.
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            {detailQuery.isError && !(detailQuery.error instanceof ApiError && detailQuery.error.status === 404) && (
              <p role="alert" className="text-danger text-sm">Could not load this conversation. <button type="button" className="underline" onClick={() => void detailQuery.refetch()}>Retry</button></p>
            )}
            {messages.length === 0 && !liveTurn && !detailQuery.isLoading && !detailQuery.isError && (
              <AgentWelcome
                prompts={status.quickPrompts}
                disabled={!status.configured}
                onPick={(prompt) => {
                  setDraft(prompt);
                  promptRef.current?.focus();
                }}
              />
            )}

            {messages.map((m) => (
              <MessageCard
                key={m.id}
                message={m}
                onOpenForm={(formId) => {
                  setMinimizedForms((prev) => ({ ...prev, [formId]: false }));
                  setForcedOpenFormId(formId);
                }}
              />
            ))}

            {pendingUserPrompt && (
              <div className="flex justify-end">
                <p className="bg-primary-soft text-foreground max-w-[78%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap">
                  {pendingUserPrompt}
                </p>
              </div>
            )}

            {liveTurn && (
              <div
                aria-live="polite"
                className="max-w-[65ch] space-y-3 py-1 text-sm"
              >
                <div className="text-muted-foreground flex items-center gap-2 text-xs">
                  <Loader2 className="text-primary size-3.5 animate-spin" aria-hidden />
                  <span>{liveTurn.statusText}</span>
                </div>

                {liveTurn.actions.length > 0 && (
                  <ul className="space-y-1 text-xs">
                    {liveTurn.actions.map((a) => (
                      <li key={a.callId} className="text-muted-foreground flex items-start gap-2">
                        {a.status === 'SUCCEEDED' ? (
                          <Check className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden />
                        ) : a.status === 'PENDING_APPROVAL' ? (
                          <Clock className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
                        ) : (
                          <AlertCircle className="text-danger mt-0.5 size-3.5 shrink-0" aria-hidden />
                        )}
                        <span>{a.summary}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {liveTurn.approvals.map((pa) => (
                  <ApprovalCard key={pa.id} approval={pa} />
                ))}

                {liveTurn.forms.map((form) => (
                  <AgentFormMessagePill
                    key={form.id}
                    form={form}
                    onOpen={(formId) => {
                      setMinimizedForms((prev) => ({ ...prev, [formId]: false }));
                      setForcedOpenFormId(formId);
                    }}
                  />
                ))}

                {liveTurn.answer && (
                  <AssistantAnswer content={liveTurn.answer} />
                )}

                {liveTurn.error && (
                  <p role="alert" className="text-danger text-xs">
                    {liveTurn.error}
                  </p>
                )}
              </div>
            )}

            <div ref={endRef} />
          </div>
        </div>

        <footer className="border-t px-4 py-3 lg:px-8">
          <div className="mx-auto max-w-3xl">
            {sendError && (
              <p role="alert" className="text-danger mb-2 text-xs">
                {sendError}
              </p>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="border-input bg-background focus-within:border-ring focus-within:ring-ring/25 rounded-2xl border p-2 shadow-sm transition-[border-color,box-shadow] focus-within:ring-2"
            >
              <label htmlFor="assistant-prompt" className="sr-only">
                Message Vaastu Agent
              </label>
              <textarea
                id="assistant-prompt"
                ref={promptRef}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={
                  status.configured
                    ? 'Ask a question or give a task…'
                    : 'Waiting for admin setup…'
                }
                disabled={!status.configured}
                readOnly={Boolean(liveTurn)}
                className="field-sizing-content placeholder:text-muted-foreground block min-h-14 max-h-40 w-full resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-base leading-6 outline-none disabled:opacity-60 md:text-sm"
              />
              <div className="flex items-center justify-end gap-3">
                {status.configured && !liveTurn && (
                  <span className="text-muted-foreground hidden text-xs sm:inline">
                    Shift + Enter for a new line
                  </span>
                )}
                <Button
                  type="submit"
                  aria-label={liveTurn ? 'Sending message' : 'Send message'}
                  className="h-11 gap-1.5 rounded-xl px-3.5"
                  disabled={!status.configured || !draft.trim() || Boolean(liveTurn)}
                >
                  {liveTurn ? (
                    <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
                  ) : (
                    <ArrowUp className="size-4" aria-hidden />
                  )}
                  {liveTurn ? 'Sending' : 'Send'}
                </Button>
              </div>
            </form>
          </div>
        </footer>

        {activePopup && (
          <AgentFormPopup
            key={activePopup.form.id}
            form={activePopup.form}
            messageId={activePopup.messageId}
            conversationId={activePopup.conversationId}
            onMinimize={() => {
              setMinimizedForms((prev) => ({ ...prev, [activePopup.form.id]: true }));
              if (forcedOpenFormId === activePopup.form.id) setForcedOpenFormId(null);
            }}
            onCompleted={() => {
              if (forcedOpenFormId === activePopup.form.id) setForcedOpenFormId(null);
            }}
          />
        )}
      </section>
    </div>
  );
}
