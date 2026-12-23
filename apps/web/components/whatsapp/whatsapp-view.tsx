'use client';

import type { WhatsappConversationDto, WhatsappMessageDto } from '@vastu/contracts';
import { toast } from 'sonner';
import {
  ArrowLeft,
  MessageCircle,
  MessageSquarePlus,
  Search,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDebounced } from '@/hooks/use-debounced';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api/client';
import {
  fetchOlderWhatsappMessages,
  mergeWhatsappMessages,
  useMarkWhatsappRead,
  useSendWhatsappMessage,
  useOpenWhatsappChat,
  useWhatsappConversations,
  useWhatsappMessages,
  type WhatsappOwnerFilter,
} from '@/lib/api/whatsapp';
import { useAuth } from '@/lib/auth';
import { useWhatsappStream } from '@/lib/whatsapp-stream';
import { cn } from '@/lib/utils';
import { AssignOwner, InboxOwnerFilters, SaveToLeadDialog } from './chat-owner';
import { Composer } from './composer';
import { TemplateDialog } from './template-dialog';
import {
  avatarInitial,
  dayLabel,
  DaySeparator,
  formatMessagePreview,
  isNewDay,
  listTimeLabel,
  MessageBubble,
  Ticks,
} from './message-bubble';

const displayNameOf = (chat: WhatsappConversationDto) =>
  chat.leadName?.trim() ||
  chat.customerName?.trim() ||
  chat.customerPhone ||
  chat.customerAddress;

const AVATAR_COLORS = ['#6a7175', '#0e8f78', '#8b5cf6', '#d9534f', '#2f80ed', '#c07b1d'];

/**
 * Like WhatsApp: a saved name shows its first letter on a colour; a number with no saved name
 * shows the blank default avatar. `size` is the Tailwind size class.
 */
function Avatar({ name, size = 'size-12' }: { name?: string | null; size?: string }) {
  const letter = avatarInitial(name);
  if (!letter) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full bg-[#dfe5e7] text-white',
          size,
        )}
      >
        <User className="size-3/5 fill-current" />
      </span>
    );
  }
  const color = AVATAR_COLORS[letter.codePointAt(0)! % AVATAR_COLORS.length];
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: color }}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full text-lg font-medium text-white',
        size,
      )}
    >
      {letter}
    </span>
  );
}

function ChatRow({
  chat,
  active,
  onSelect,
  showOwner,
}: {
  chat: WhatsappConversationDto;
  showOwner: boolean;
  active: boolean;
  onSelect: () => void;
}) {
  const name = displayNameOf(chat);
  const about = [chat.phoneLabel, showOwner && chat.leadId ? (chat.ownerName ?? 'Unassigned') : null]
    .filter(Boolean)
    .join(' · ');
  const preview = formatMessagePreview(chat.lastMessageType, chat.lastMessageText);

  const unread = chat.unreadCount > 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex w-full items-center gap-3 px-3 text-left transition-colors hover:bg-[#f5f6f6] focus-visible:bg-[#f5f6f6] focus-visible:outline-none',
        active && 'bg-[#f0f2f5] hover:bg-[#f0f2f5]',
      )}
    >
      <Avatar name={chat.customerName} />
      <span className="min-w-0 flex-1 border-b border-[#e9edef] py-3">
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[1rem] text-[#111b21]">{name}</span>
            {chat.contactMatchStatus !== 'MATCHED' && (
              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-800">
                {chat.contactMatchStatus === 'AMBIGUOUS' ? 'Ambiguous' : 'Unmatched'}
              </span>
            )}
          </span>
          {chat.lastMessageAt && (
            <span
              className={cn(
                'shrink-0 text-xs',
                unread ? 'font-medium text-[#1fa855]' : 'text-[#667781]',
              )}
            >
              {listTimeLabel(chat.lastMessageAt)}
            </span>
          )}
        </span>
        {about && <span className="block truncate text-xs text-[#667781]">{about}</span>}
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1 text-[0.875rem] text-[#667781]">
            {chat.lastMessageDirection === 'OUTBOUND' && chat.lastMessageStatus && (
              <Ticks status={chat.lastMessageStatus} />
            )}
            <span className="truncate">{preview}</span>
          </span>
          {unread && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#25d366] px-1.5 text-[0.75rem] font-medium text-white">
              {chat.unreadCount}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

export function WhatsappView() {
  const router = useRouter();
  const params = useSearchParams();
  // A link such as /whatsapp?phone=…&name=… is read once and then removed from the address bar,
  // so a refresh, the back button or a later visit never re-opens the dialog.
  const paramsKey = params.toString();
  const [seenKey, setSeenKey] = useState(paramsKey);
  const [deep, setDeep] = useState({
    conversation: params.get('conversation'),
    phone: params.get('phone'),
    name: params.get('name'),
  });
  const deepConversation = deep.conversation;
  const deepPhone = deep.phone;
  const deepName = deep.name;
  // `undefined` = the person has not picked a chat yet, so a deep link (if any) decides.
  const [pickedId, setPickedId] = useState<string | null | undefined>(
    deepConversation ?? undefined,
  );
  const [pendingActive, setPendingActive] = useState<WhatsappConversationDto | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);

  // A new link while this page is already open (e.g. Start chat on another lead).
  if (paramsKey !== seenKey) {
    setSeenKey(paramsKey);
    if (paramsKey) {
      setDeep({
        conversation: params.get('conversation'),
        phone: params.get('phone'),
        name: params.get('name'),
      });
      setPickedId(params.get('conversation') ?? undefined);
    }
  }
  useEffect(() => {
    if (paramsKey) router.replace('/whatsapp', { scroll: false });
  }, [paramsKey, router]);
  const [search, setSearch] = useState('');
  const [olderByConv, setOlderByConv] = useState<Record<string, WhatsappMessageDto[]>>({});
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhaustedByConv, setExhaustedByConv] = useState<Record<string, boolean>>({});
  const thread = useRef<HTMLDivElement>(null);
  const lastBottomIdRef = useRef<string | null>(null);

  // /whatsapp?phone=... goes straight to that number's chat room.
  const { mutateAsync: openChat } = useOpenWhatsappChat();
  useEffect(() => {
    if (!deepPhone) return;
    let stale = false;
    openChat({ phone: deepPhone, ...(deepName ? { name: deepName } : {}) }).then(
      (conversation) => {
        if (stale) return;
        setPendingActive(conversation);
        setPickedId(conversation.id);
      },
      (err: unknown) => {
        if (!stale) toast.error(err instanceof ApiError ? err.message : 'Could not open the chat.');
      },
    );
    return () => {
      stale = true;
    };
  }, [deepPhone, deepName, openChat]);
  const activeId = pickedId ?? null;
  const { connected: live } = useWhatsappStream();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  // Admin and Sales leaders work with the whole team's chats; everyone else sees their own.
  const isTeamViewer = isAdmin || (user?.role === 'SALES' && user.isLead === true);
  const [ownerFilter, setOwnerFilter] = useState<WhatsappOwnerFilter>({});
  const [saveToLeadOpen, setSaveToLeadOpen] = useState(false);
  const conversationsQuery = useWhatsappConversations(useDebounced(search.trim(), 300), 'ALL', live, ownerFilter);
  const chats = conversationsQuery.data?.items ?? [];
  const active =
    chats.find((c) => c.id === activeId) ??
    (pendingActive && pendingActive.id === activeId ? pendingActive : null);

  const messagesQuery = useWhatsappMessages(activeId, live);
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
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-semibold tracking-tight">WhatsApp</h1>
            <div className="flex items-center gap-2">
              <span
                role="status"
                aria-label={live ? 'Live updates on' : 'Reconnecting to live updates'}
                className={cn(
                  'flex items-center gap-1.5 text-[0.6875rem]',
                  live ? 'text-emerald-700' : 'text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'size-2 rounded-full',
                    live ? 'bg-emerald-500' : 'bg-muted-foreground/50',
                  )}
                />
                {live ? 'Live' : 'Reconnecting'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setNewChatOpen(true)}
              >
                <MessageSquarePlus /> New chat
              </Button>
            </div>
          </div>
          {isTeamViewer && (
            <InboxOwnerFilters isAdmin={isAdmin} seesUnknown={isTeamViewer} value={ownerFilter} onChange={setOwnerFilter} />
          )}
          <label className="flex h-9 items-center gap-3 rounded-lg bg-[#f0f2f5] px-3 focus-within:ring-2 focus-within:ring-[#00a884]/40">
            <Search className="size-4 text-[#54656f]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search or start new chat"
              aria-label="Search chats"
              className="w-full bg-transparent text-sm outline-none"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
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
                : 'No conversations yet. Customer messages sent to your WhatsApp number will appear here, or start one with a template.'}
            </p>
          ) : (
            chats.map((c) => (
              <ChatRow
                key={c.id}
                chat={c}
                showOwner={isTeamViewer}
                active={c.id === activeId}
                onSelect={() => {
                  lastBottomIdRef.current = null;
                  setPickedId(c.id);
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
            <header className="flex items-center gap-3 border-b bg-[#f0f2f5] px-4 py-2.5">
              <button
                type="button"
                className="hover:bg-muted grid size-10 shrink-0 place-items-center rounded-lg md:hidden"
                aria-label="Back to chats"
                onClick={() => setPickedId(null)}
              >
                <ArrowLeft className="size-5" />
              </button>
              <Avatar name={active.customerName} size="size-10" />
              <div className="min-w-0">
                <p className="truncate text-[1rem] text-[#111b21]">{displayNameOf(active)}</p>
                <p className="text-[0.8125rem] text-[#667781]">
                  {[
                    active.customerPhone ?? active.customerAddress,
                    active.phoneLabel,
                    isTeamViewer && active.leadId ? (active.ownerName ?? 'Unassigned') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
                {active.leadId && (
                  <Button type="button" size="sm" variant="ghost" asChild>
                    <Link href={`/leads/${active.leadId}`}>Lead</Link>
                  </Button>
                )}
                {active.canAssign && active.leadId && (
                  <AssignOwner
                    key={active.id}
                    leadId={active.leadId}
                    ownerId={active.ownerId}
                  />
                )}
                {isTeamViewer && active.contactMatchStatus === 'UNMATCHED' && active.customerPhone && (
                  <Button type="button" size="sm" onClick={() => setSaveToLeadOpen(true)}>
                    Save to a lead
                  </Button>
                )}
                {active.customerPhone && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setTemplateOpen(true)}
                  >
                    Template
                  </Button>
                )}
              </div>
            </header>
            <div
              ref={thread}
              role="log"
              aria-label="Conversation messages"
              className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-[8%]"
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
                messages.map((m, i) => {
                  const prev = i > 0 ? messages[i - 1]! : null;
                  const newDay = isNewDay(prev?.timestamp ?? null, m.timestamp);
                  const tail = newDay || prev?.direction !== m.direction;
                  return (
                    <div key={m.id}>
                      {newDay && <DaySeparator label={dayLabel(m.timestamp)} />}
                      <MessageBubble message={m} tail={tail} />
                    </div>
                  );
                })
              )}
            </div>
            {!active.replyEligible && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-[#fff5c4] px-4 py-2 text-xs text-[#54656f]">
                <span>
                  The 24-hour reply window is closed. Send an approved template, or wait for the
                  customer to message again.
                </span>
                {active.customerPhone && (
                  <Button type="button" size="sm" onClick={() => setTemplateOpen(true)}>
                    Send template
                  </Button>
                )}
              </div>
            )}
            <Composer
              key={active.id}
              disabled={!active.replyEligible}
              placeholder={
                active.replyEligible
                  ? 'Type a message'
                  : '24-hour reply window is closed. Send a template to reopen the chat.'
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

      {active && active.customerPhone && (
        <TemplateDialog
          key={`tpl-${active.id}`}
          open={templateOpen}
          onOpenChange={setTemplateOpen}
          target={{ kind: 'conversation', conversationId: active.id, label: displayNameOf(active) }}
        />
      )}
      {saveToLeadOpen && active?.customerPhone && (
        <SaveToLeadDialog
          phone={active.customerPhone}
          name={active.customerName}
          onClose={() => setSaveToLeadOpen(false)}
        />
      )}
      <TemplateDialog
        key="new"
        open={newChatOpen}
        onOpenChange={setNewChatOpen}
        target={{ kind: 'new' }}
        onSent={(conversation) => {
          if (conversation) {
            setPendingActive(conversation);
            setPickedId(conversation.id);
          }
        }}
      />
    </div>
  );
}
