'use client';

import type { WhatsappConversationDto, WhatsappMessageDto } from '@vastu/contracts';
import { ArrowLeft, MessageCircle, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import {
  fetchOlderWhatsappMessages,
  mergeWhatsappMessages,
  useMarkWhatsappRead,
  useSendWhatsappMessage,
  useWhatsappConversations,
  useWhatsappMessages,
} from '@/lib/api/whatsapp';
import { cn } from '@/lib/utils';
import { Composer } from './composer';
import { formatMessagePreview, MessageBubble, Ticks, timeOf } from './message-bubble';

const displayNameOf = (chat: WhatsappConversationDto) =>
  chat.customerName?.trim() || chat.customerPhone || chat.customerAddress;

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

function Avatar({ name }: { name: string }) {
  return (
    <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
      {initials(name)}
    </span>
  );
}

function ChatRow({
  chat,
  active,
  onSelect,
}: {
  chat: WhatsappConversationDto;
  active: boolean;
  onSelect: () => void;
}) {
  const name = displayNameOf(chat);
  const preview = formatMessagePreview(chat.lastMessageType, chat.lastMessageText);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'hover:bg-muted flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left focus-visible:ring-2 focus-visible:ring-ring',
        active && 'bg-primary-soft hover:bg-primary-soft',
      )}
    >
      <Avatar name={name} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-medium">{name}</span>
            {chat.contactMatchStatus !== 'MATCHED' && (
              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                {chat.contactMatchStatus === 'AMBIGUOUS' ? 'Ambiguous' : 'Unmatched'}
              </span>
            )}
          </span>
          {chat.lastMessageAt && (
            <span className="text-muted-foreground shrink-0 text-xs">
              {timeOf(chat.lastMessageAt)}
            </span>
          )}
        </span>
        <span className="text-muted-foreground flex items-center gap-1 text-xs">
          {chat.lastMessageDirection === 'OUTBOUND' && chat.lastMessageStatus && (
            <Ticks status={chat.lastMessageStatus} />
          )}
          <span className="truncate">{preview}</span>
        </span>
      </span>
      {chat.unreadCount > 0 && (
        <span className="bg-primary text-primary-foreground flex size-5 shrink-0 items-center justify-center rounded-full text-[11px]">
          {chat.unreadCount}
        </span>
      )}
    </button>
  );
}

export function WhatsappView() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [olderByConv, setOlderByConv] = useState<Record<string, WhatsappMessageDto[]>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhaustedByConv, setExhaustedByConv] = useState<Record<string, boolean>>({});
  const thread = useRef<HTMLDivElement>(null);
  const lastBottomIdRef = useRef<string | null>(null);

  const conversationsQuery = useWhatsappConversations(search);
  const chats = conversationsQuery.data?.items ?? [];
  const active = chats.find((c) => c.id === activeId) ?? null;

  const messagesQuery = useWhatsappMessages(activeId);
  const latestItems = messagesQuery.data?.items;
  const totalMessages = messagesQuery.data?.total ?? 0;

  const messages = useMemo(() => {
    const older = activeId ? (olderByConv[activeId] ?? []) : [];
    const latest = latestItems ?? [];
    return mergeWhatsappMessages(older, latest);
  }, [activeId, olderByConv, latestItems]);

  const hasOlder =
    Boolean(activeId) &&
    messages.length > 0 &&
    messages.length < totalMessages &&
    !exhaustedByConv[activeId!];

  const markRead = useMarkWhatsappRead();
  const markReadMutate = markRead.mutate;
  const sendMessage = useSendWhatsappMessage();

  const activeUnread = active?.unreadCount ?? 0;
  const lastMessageId = messages.at(-1)?.id;
  useEffect(() => {
    if (activeId && activeUnread > 0) {
      markReadMutate({ conversationId: activeId, lastReadMessageId: lastMessageId });
    }
  }, [activeId, activeUnread, lastMessageId, markReadMutate]);

  // Scroll to bottom when switching conversations or when a new message lands at the end.
  useEffect(() => {
    const el = thread.current;
    if (!el) return;
    if (!lastMessageId) {
      lastBottomIdRef.current = null;
      return;
    }
    if (lastBottomIdRef.current !== lastMessageId) {
      el.scrollTop = el.scrollHeight;
      lastBottomIdRef.current = lastMessageId;
    }
  }, [activeId, lastMessageId]);

  const loadOlder = async () => {
    if (!activeId || loadingOlder || messages.length === 0) return;
    const oldest = messages[0]!;
    const el = thread.current;
    const prevHeight = el?.scrollHeight ?? 0;

    setLoadingOlder(true);
    try {
      const page = await fetchOlderWhatsappMessages(activeId, oldest.id);
      if (page.items.length === 0) {
        setExhaustedByConv((prev) => ({ ...prev, [activeId]: true }));
        return;
      }
      setOlderByConv((prev) => ({
        ...prev,
        [activeId]: mergeWhatsappMessages(page.items, prev[activeId] ?? []),
      }));
      requestAnimationFrame(() => {
        if (el) {
          el.scrollTop += el.scrollHeight - prevHeight;
        }
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const listError = conversationsQuery.error;
  const isForbidden = listError instanceof ApiError && listError.status === 403;

  return (
    <div className="bg-background grid h-full min-h-0 grid-cols-1 md:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className={cn('flex min-h-0 flex-col border-r', active && 'hidden md:flex')}>
        <div className="space-y-4 border-b p-4">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-semibold tracking-tight">WhatsApp</h1>
          </div>
          <label className="bg-muted focus-within:ring-ring flex min-h-10 items-center gap-2 rounded-lg px-3 focus-within:ring-2">
            <Search className="text-muted-foreground size-4" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {conversationsQuery.isLoading ? (
            <p className="text-muted-foreground p-4 text-sm">Loading conversations…</p>
          ) : isForbidden ? (
            <p className="text-muted-foreground p-4 text-sm">
              WhatsApp inbox is restricted to pilot admins while staff permissions are being rolled
              out.
            </p>
          ) : listError ? (
            <p className="text-destructive p-4 text-sm">
              Could not load conversations. Please refresh and try again.
            </p>
          ) : chats.length === 0 ? (
            <p className="text-muted-foreground p-4 text-sm">
              {search.trim()
                ? 'No conversations match your search.'
                : 'No conversations yet. Customer messages sent to your WhatsApp number will appear here.'}
            </p>
          ) : (
            chats.map((c) => (
              <ChatRow
                key={c.id}
                chat={c}
                active={c.id === activeId}
                onSelect={() => {
                  lastBottomIdRef.current = null;
                  setActiveId(c.id);
                }}
              />
            ))
          )}
        </div>
      </aside>

      <section className={cn('flex min-h-0 flex-col chat-wallpaper', !active && 'hidden md:flex')}>
        {!active ? (
          <div className="text-muted-foreground m-auto flex flex-col items-center gap-3 p-6 text-center">
            <MessageCircle className="text-primary size-9" aria-hidden="true" />
            <h2 className="text-foreground text-lg font-semibold">Select a conversation</h2>
            <p className="text-sm">Choose a chat to read messages and reply.</p>
          </div>
        ) : (
          <>
            <header className="bg-background flex items-center gap-3 border-b px-4 py-3">
              <button
                type="button"
                className="hover:bg-muted grid size-10 shrink-0 place-items-center rounded-lg md:hidden"
                aria-label="Back to chats"
                onClick={() => setActiveId(null)}
              >
                <ArrowLeft className="size-5" />
              </button>
              <Avatar name={displayNameOf(active)} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{displayNameOf(active)}</p>
                <p className="text-muted-foreground text-xs">
                  {active.customerPhone ?? active.customerAddress}
                </p>
              </div>
            </header>
            <div
              ref={thread}
              role="log"
              aria-label="Conversation messages"
              className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-5 sm:px-6"
            >
              {hasOlder && (
                <div className="flex justify-center pb-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingOlder}
                    onClick={() => void loadOlder()}
                  >
                    {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
                  </Button>
                </div>
              )}
              {messagesQuery.isLoading && messages.length === 0 ? (
                <p className="text-muted-foreground text-center text-sm">Loading messages…</p>
              ) : messagesQuery.error && messages.length === 0 ? (
                <p className="text-destructive text-center text-sm">
                  Could not load conversation history.
                </p>
              ) : messages.length === 0 ? (
                <p className="text-muted-foreground text-center text-sm">No messages yet.</p>
              ) : (
                messages.map((m) => <MessageBubble key={m.id} message={m} />)
              )}
            </div>
            <Composer
              key={active.id}
              disabled={!active.replyEligible}
              placeholder={
                active.replyEligible
                  ? 'Type a message'
                  : '24-hour reply window is closed. Wait for the customer to message again.'
              }
              onSend={async (text, clientRequestId) => {
                try {
                  const res = await sendMessage.mutateAsync({
                    conversationId: active.id,
                    text,
                    clientRequestId,
                  });
                  if (res.outcome === 'failed') {
                    return {
                      clearDraft: false,
                      error: res.errorMessage ?? 'Message could not be sent. Your draft was kept.',
                    };
                  }
                  if (res.outcome === 'uncertain') {
                    return {
                      clearDraft: true,
                      notice:
                        res.errorMessage ??
                        'Delivery could not be confirmed. Do not send a second copy yet.',
                    };
                  }
                  return { clearDraft: true };
                } catch (err) {
                  const message =
                    err instanceof ApiError
                      ? err.message
                      : 'Could not reach the server. Your draft was kept for retry.';
                  return { clearDraft: false, error: message };
                }
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
