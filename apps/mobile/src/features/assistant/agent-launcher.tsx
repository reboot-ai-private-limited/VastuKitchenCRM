import { hasReadError } from '@/components/ui/query-feedback';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Markdown from 'react-native-markdown-display';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistantConversationDetailDto, AssistantConversationListDto, AssistantConversationSummaryDto, AssistantStatusDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { ensureAccessToken, request } from '@/lib/api/client';
import {
  appendCompletedTurn,
  applyAssistantSseEvent,
  initialLiveTurnState,
  shouldShowPendingMessage,
  type LiveTurnState,
} from '@/lib/assistant-stream';
import { useSession } from '@/lib/auth/session';
import { AgentOrbit } from './agent-orbit';
import { MobileAgentFormMessagePill, MobileAgentFormPopup } from './agent-form-card';
import { streamMobileAssistantMessage } from './stream-message';

export function AgentLauncher() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const [visible, setVisible] = useState(false);
  const [tab, setTab] = useState<'chat' | 'history'>('chat');
  const [conversation, setConversation] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [liveTurn, setLiveTurn] = useState<LiveTurnState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minimizedForms, setMinimizedForms] = useState<Record<string, boolean>>({});
  const [forcedOpenFormId, setForcedOpenFormId] = useState<string | null>(null);
  const status = useQuery({ queryKey: ['assistant', 'status', user?.id], queryFn: () => request<AssistantStatusDto>('GET', '/assistant/status'), enabled: user?.role === 'ADMIN', retry: false });
  const history = useQuery({
    queryKey: ['assistant', 'conversations', user?.id],
    queryFn: () => request<AssistantConversationListDto>('GET', '/assistant/conversations'),
    enabled: visible && tab === 'history' && user?.role === 'ADMIN',
  });
  const detail = useQuery({
    queryKey: ['assistant', 'conversation', conversation],
    queryFn: () => request<AssistantConversationDetailDto>('GET', `/assistant/conversations/${conversation}`),
    enabled: visible && !!conversation && !sending,
  });
  const approvalDecision = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'confirm' | 'reject' }) =>
      request('POST', `/assistant/approvals/${encodeURIComponent(id)}/${decision}`, {}),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation', conversation] }),
  });
  const feedback = useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: 'up' | 'down' }) =>
      request('POST', `/assistant/messages/${encodeURIComponent(id)}/feedback`, { rating }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation', conversation] }),
  });

  const messages = detail.data?.messages ?? [];
  const activePopup = (() => {
    if (!conversation) return null;
    if (forcedOpenFormId) {
      for (const m of messages) {
        const hit = m.formRequests?.find((f) => f.id === forcedOpenFormId && f.status === 'OPEN');
        if (hit) return { form: hit, messageId: m.id, conversationId: conversation };
      }
    }
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    const latestOpen = lastAssistant?.formRequests?.find(
      (f) => f.status === 'OPEN' && !minimizedForms[f.id],
    );
    if (latestOpen && lastAssistant) {
      return { form: latestOpen, messageId: lastAssistant.id, conversationId: conversation };
    }
    return null;
  })();

  const hasActivePopup = Boolean(activePopup);
  const liveAnswer = liveTurn?.answer ?? '';
  const liveStatus = liveTurn?.statusText ?? '';
  const messageCount = messages.length;

  useEffect(() => {
    if (!visible || tab !== 'chat' || hasActivePopup) return;
    const t = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 40);
    return () => clearTimeout(t);
  }, [visible, tab, hasActivePopup, messageCount, pendingMessage, liveAnswer, liveStatus]);

  if (user?.role !== 'ADMIN' || !status.data?.enabled) return null;

  const send = async (prompt?: string) => {
    const text = (prompt ?? draft).trim();
    if (!text || sendingRef.current || !status.data?.configured) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    setDraft('');
    setPendingMessage(text);
    setLiveTurn(initialLiveTurnState());
    let id = conversation;
    let convSummary: AssistantConversationSummaryDto | null = detail.data?.conversation ?? null;
    try {
      if (!id) {
        const created = await request<AssistantConversationSummaryDto>('POST', '/assistant/conversations', { title: text.slice(0, 60) });
        id = created.id;
        convSummary = created;
        setConversation(id);
      }
      const token = await ensureAccessToken();
      if (!token) throw new Error('Session expired. Please sign in again.');
      const doneEvent = await streamMobileAssistantMessage({
        conversationId: id,
        content: text,
        token,
        onEvent: (ev) => {
          setLiveTurn((prev) => applyAssistantSseEvent(prev ?? initialLiveTurnState(), ev));
        },
      });
      const fallbackConv: AssistantConversationSummaryDto = convSummary ?? {
        id,
        title: text.slice(0, 60),
        lastMessageAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      queryClient.setQueryData<AssistantConversationDetailDto>(
        ['assistant', 'conversation', id],
        (prev) =>
          appendCompletedTurn(prev, {
            conversation: fallbackConv,
            userContent: text,
            doneEvent,
          }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach Vaastu Agent.');
      if (id) {
        await queryClient
          .fetchQuery({
            queryKey: ['assistant', 'conversation', id],
            staleTime: 0,
            queryFn: () =>
              request<AssistantConversationDetailDto>('GET', `/assistant/conversations/${id}`),
          })
          .catch(() => undefined);
      }
    } finally {
      setPendingMessage(null);
      setLiveTurn(null);
      setSending(false);
      sendingRef.current = false;
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
      if (id) {
        void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversation', id] });
      }
    }
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Open Vaastu Agent" onPress={() => setVisible(true)} style={styles.launcher}>
        <Image source={require('../../../assets/vaastu-agent-round.png')} style={styles.icon} />
      </Pressable>
      <BottomSheet
        visible={visible}
        scrollRef={scrollRef}
        onClose={() => setVisible(false)}
        onBack={() => {
          if (activePopup) {
            setMinimizedForms((prev) => ({ ...prev, [activePopup.form.id]: true }));
            if (forcedOpenFormId === activePopup.form.id) setForcedOpenFormId(null);
            return;
          }
          if (tab === 'history') {
            setTab('chat');
            return;
          }
          setVisible(false);
        }}
        title="Vaastu Agent"
        titleIcon={<Image source={require('../../../assets/vaastu-agent-round.png')} style={styles.headerIcon} />}
        subtitle="Your CRM assistant"
        footer={tab === 'chat' && !activePopup ? (
          <View style={styles.composer}>
            <TextInput accessibilityLabel="Message Vaastu Agent" value={draft} onChangeText={setDraft} multiline placeholder="Ask about your work..." placeholderTextColor={colors.mutedForeground} style={styles.input} editable={!sending && status.data.configured} />
            <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: sending || !draft.trim() || !status.data.configured }} disabled={sending || !draft.trim() || !status.data.configured} onPress={() => void send()} style={[styles.send, (sending || !draft.trim() || !status.data.configured) && styles.sendDisabled]}>
              {sending ? <ActivityIndicator color={colors.primaryForeground} /> : <Feather name="arrow-up" size={20} color={colors.primaryForeground} />}
            </Pressable>
          </View>
        ) : undefined}
      >
        <View style={styles.content}>
          <View style={styles.tabs} accessibilityRole="tablist">
            {(['chat', 'history'] as const).map((item) => (
              <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => setTab(item)} style={[styles.tab, tab === item && styles.activeTab]}>
                <Text variant="caption" color={tab === item ? colors.primaryForeground : colors.foreground}>{item === 'chat' ? 'Current chat' : 'Chat history'}</Text>
              </Pressable>
            ))}
          </View>
          {tab === 'history' ? (
            <View style={styles.history}>
              <Pressable accessibilityRole="button" disabled={sending} onPress={() => { setConversation(null); setDraft(''); setError(null); setMinimizedForms({}); setForcedOpenFormId(null); setTab('chat'); }} style={styles.newChat}>
                <Feather name="plus" size={18} color={colors.primary} /><Text color={colors.primary}>New chat</Text>
              </Pressable>
              {history.isLoading && <ActivityIndicator color={colors.primary} />}
              {hasReadError(history) && <Pressable accessibilityRole="button" onPress={() => void history.refetch()}><Text color={colors.destructive}>Could not load chats. Tap to retry.</Text></Pressable>}
              {history.data?.items.length === 0 && <Text muted>No previous chats yet.</Text>}
              {history.data?.items.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" disabled={sending} onPress={() => { setConversation(item.id); setError(null); setMinimizedForms({}); setForcedOpenFormId(null); setTab('chat'); }} style={styles.historyItem}>
                  <Feather name="message-circle" size={18} color={colors.primary} />
                  <Text numberOfLines={2} style={styles.historyTitle}>{item.title}</Text>
                  <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
                </Pressable>
              ))}
            </View>
          ) : activePopup ? (
            <MobileAgentFormPopup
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
          ) : <>
          {!conversation && !pendingMessage && !sending && (
            <View style={styles.welcome}>
              <AgentOrbit prompts={status.data.quickPrompts} />
              <Text variant="section">How can I help you today?</Text>
              <Text muted>Choose a suggestion or ask your own question.</Text>
            </View>
          )}
          {!conversation && !pendingMessage && !sending && <View style={styles.suggestions}>{status.data.quickPrompts.map((prompt) => (
            <LinearGradient key={prompt.id} colors={[colors.primarySoft, colors.primary, colors.primarySoft]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.suggestionOutline}>
              <Pressable accessibilityRole="button" disabled={sending || !status.data.configured} onPress={() => void send(prompt.prompt)} style={styles.suggestion}>
                <Text>{prompt.label}</Text>
              </Pressable>
            </LinearGradient>
          ))}</View>}
            {detail.isLoading && conversation && <ActivityIndicator color={colors.primary} />}
            {hasReadError(detail) && <Text color={colors.destructive}>Could not load this conversation. Close and reopen Vaastu Agent to retry.</Text>}
            {detail.data?.messages.map((message) => (
              <View key={message.id} style={[styles.message, message.role === 'user' && styles.userMessage]}>
                {message.role === 'assistant' && <View style={styles.agentLabel}><Image source={require('../../../assets/vaastu-agent-round.png')} style={styles.messageIcon} /><Text variant="caption" color={colors.primary}>Vaastu Agent</Text></View>}
                {message.role === 'assistant' ? <Markdown style={markdownStyles}>{message.content}</Markdown> : <Text>{message.content}</Text>}
                {message.actionsTaken.map((action) => (
                  <View key={action.callId} style={styles.result}><Feather name="check-circle" size={15} color={colors.primary} /><Text style={styles.resultText}>{action.summary}</Text></View>
                ))}
                {message.partialFailures.map((action) => (
                  <View key={action.callId} style={styles.result}><Feather name="alert-circle" size={15} color={colors.destructive} /><Text color={colors.destructive} style={styles.resultText}>{action.summary}</Text></View>
                ))}
                {message.pendingApprovals.map((approval) => (
                  <View key={approval.id} style={styles.approval}>
                    <Text>{approval.previewSummary}</Text>
                    <Text variant="caption" muted>{approval.status === 'PENDING' ? 'Waiting for approval' : approval.status}</Text>
                    {approval.status === 'PENDING' && <View style={styles.approvalActions}>
                      <Pressable accessibilityRole="button" disabled={approvalDecision.isPending} onPress={() => approvalDecision.mutate({ id: approval.id, decision: 'confirm' })} style={styles.approveButton}><Text color={colors.primaryForeground}>Approve</Text></Pressable>
                      <Pressable accessibilityRole="button" disabled={approvalDecision.isPending} onPress={() => approvalDecision.mutate({ id: approval.id, decision: 'reject' })} style={styles.cancelButton}><Text>Cancel</Text></Pressable>
                    </View>}
                  </View>
                ))}
                {message.formRequests?.map((form) => (
                  <MobileAgentFormMessagePill
                    key={form.id}
                    form={form}
                    onOpen={(formId) => {
                      setMinimizedForms((prev) => ({ ...prev, [formId]: false }));
                      setForcedOpenFormId(formId);
                    }}
                    onNavigate={() => setVisible(false)}
                  />
                ))}
                {message.role === 'assistant' && <View style={styles.feedback}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Helpful answer" disabled={feedback.isPending} onPress={() => feedback.mutate({ id: message.id, rating: 'up' })}><Feather name="thumbs-up" size={18} color={message.feedback?.rating === 'up' ? colors.primary : colors.mutedForeground} /></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Not helpful" disabled={feedback.isPending} onPress={() => feedback.mutate({ id: message.id, rating: 'down' })}><Feather name="thumbs-down" size={18} color={message.feedback?.rating === 'down' ? colors.destructive : colors.mutedForeground} /></Pressable>
                </View>}
              </View>
            ))}
          {approvalDecision.error && <Text color={colors.destructive}>{approvalDecision.error.message}</Text>}
          {feedback.error && <Text color={colors.destructive}>{feedback.error.message}</Text>}
          {shouldShowPendingMessage(messages, pendingMessage) && (
            <View style={[styles.message, styles.userMessage]}>
              <Text>{pendingMessage}</Text>
            </View>
          )}
          {sending && liveTurn ? (
            <View style={styles.message}>
              <View style={styles.agentLabel}>
                <Image source={require('../../../assets/vaastu-agent-round.png')} style={styles.messageIcon} />
                <Text variant="caption" color={colors.primary}>Vaastu Agent</Text>
              </View>
              {liveTurn.actions
                .filter((a) => a.status === 'SUCCEEDED')
                .map((action) => (
                  <View key={action.callId} style={styles.result}>
                    <Feather name="check-circle" size={15} color={colors.primary} />
                    <Text style={styles.resultText}>{action.summary}</Text>
                  </View>
                ))}
              {liveTurn.actions
                .filter((a) => a.status !== 'SUCCEEDED')
                .map((action) => (
                  <View key={action.callId} style={styles.result}>
                    <Feather name="alert-circle" size={15} color={colors.destructive} />
                    <Text color={colors.destructive} style={styles.resultText}>{action.summary}</Text>
                  </View>
                ))}
              {liveTurn.answer ? <Markdown style={markdownStyles}>{liveTurn.answer}</Markdown> : null}
              {!liveTurn.done ? (
                <View style={styles.thinking}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text muted>{liveTurn.statusText || 'Vaastu Agent is working...'}</Text>
                </View>
              ) : null}
            </View>
          ) : sending ? (
            <View style={styles.thinking}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text muted>Vaastu Agent is working...</Text>
            </View>
          ) : null}
          {error && <Text color={colors.destructive}>{error}</Text>}
          </>}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  launcher: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', marginLeft: 6 },
  icon: { width: 48, height: 48, borderRadius: 24 },
  headerIcon: { width: 40, height: 40, borderRadius: 20 },
  content: { minHeight: 320, gap: 10, paddingBottom: 12 },
  tabs: { flexDirection: 'row', backgroundColor: colors.muted, padding: 3, borderRadius: 12 },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  activeTab: { backgroundColor: colors.primary },
  history: { gap: 8 },
  newChat: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 },
  historyItem: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.pageSoft },
  historyTitle: { flex: 1 },
  welcome: { alignItems: 'center', gap: 8, paddingVertical: 22 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestionOutline: { alignSelf: 'flex-start', borderRadius: 20, padding: 1.5 },
  suggestion: { backgroundColor: colors.card, borderRadius: 19, paddingHorizontal: 16, paddingVertical: 10 },
  message: { alignSelf: 'stretch', padding: 14, gap: 6, borderRadius: 16, backgroundColor: colors.pageSoft, borderWidth: 1, borderColor: colors.border },
  userMessage: { alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  agentLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  messageIcon: { width: 24, height: 24, borderRadius: 12 },
  result: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingTop: 5 },
  resultText: { flex: 1 },
  approval: { gap: 8, backgroundColor: colors.primarySoft, padding: 12, borderRadius: 12 },
  approvalActions: { flexDirection: 'row', gap: 8 },
  approveButton: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  cancelButton: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  feedback: { flexDirection: 'row', gap: 20, paddingTop: 10 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.pageSoft, borderRadius: 20, padding: 6 },
  input: { flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 8, color: colors.foreground },
  send: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.45 },
});

const markdownStyles = {
  body: { color: colors.foreground, fontSize: 14, lineHeight: 21 },
  heading1: { color: colors.foreground, fontSize: 18 },
  heading2: { color: colors.foreground, fontSize: 16 },
  heading3: { color: colors.foreground, fontSize: 15 },
  paragraph: { marginTop: 4, marginBottom: 8 },
  bullet_list: { marginVertical: 4 },
  ordered_list: { marginVertical: 4 },
};
