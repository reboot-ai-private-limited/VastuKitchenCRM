import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import type { WhatsappConversationDto, WhatsappMessageDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Text } from '@/components/ui/text';
import { colors, radius, space, tone } from '@/constants/theme';
import { getWhatsappMediaSource } from '@/lib/api/endpoints/whatsapp';
import { formatDate } from '@/lib/format';
import {
  STATUS_TEXT,
  bubbleText,
  chatOrder,
  chatTitle,
  newDay,
  newRequestId,
} from './whatsapp-helpers';
import {
  useMarkWhatsappRead,
  useResolveWhatsapp,
  useSendWhatsapp,
  useWhatsappMessages,
} from './use-whatsapp';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

function Photo({ message }: { message: WhatsappMessageDto }) {
  const [source, setSource] = useState<Awaited<ReturnType<typeof getWhatsappMediaSource>>>(null);
  useEffect(() => {
    let live = true;
    void getWhatsappMediaSource(message.id).then((s) => live && setSource(s));
    return () => {
      live = false;
    };
  }, [message.id]);
  if (!source) return null;
  return <Image source={source} style={styles.photo} contentFit="cover" accessibilityLabel="Photo" />;
}

function Bubble({ m }: { m: WhatsappMessageDto }) {
  const mine = m.direction === 'OUTBOUND';
  const failed = m.status === 'failed' || m.status === 'uncertain';
  const caption = m.type === 'image' && m.mediaAvailable ? (m.text?.trim() ?? '') : bubbleText(m);
  return (
    <View style={[styles.bubbleRow, mine ? styles.mine : styles.theirs]}>
      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
        {m.type === 'image' && m.mediaAvailable ? <Photo message={m} /> : null}
        {caption ? <Text color={colors.inkDeep}>{caption}</Text> : null}
        {m.mediaAvailable && m.type !== 'image' ? (
          <Text variant="caption" muted>
            Open this file on the web inbox.
          </Text>
        ) : null}
        <View style={styles.meta}>
          <Text variant="caption" muted>
            {time(m.timestamp)}
            {mine ? ` · ${STATUS_TEXT[m.status]}` : ''}
          </Text>
          {failed ? <Feather name="alert-circle" size={13} color={tone.danger.fg} /> : null}
        </View>
        {m.errorMessage && failed ? (
          <Text variant="caption" color={tone.danger.fg}>
            {m.errorMessage}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function WhatsappChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useWhatsappMessages(id);
  const markRead = useMarkWhatsappRead();
  const send = useSendWhatsapp(id);
  const resolve = useResolveWhatsapp(id);
  const [text, setText] = useState('');
  const scroller = useRef<ScrollViewInstance>(null);
  const requestId = useRef(newRequestId());

  // The chat's own row (name, reply window) comes from the list the person came from.
  const chat = useMemo(() => {
    const lists = qc.getQueriesData<{ pages: { items: WhatsappConversationDto[] }[] }>({
      queryKey: ['whatsapp', 'conversations'],
    });
    for (const [, data] of lists)
      for (const p of data?.pages ?? []) {
        const hit = p.items.find((c) => c.id === id);
        if (hit) return hit;
      }
    return undefined;
    // Re-read after sends and refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc, id, q.dataUpdatedAt]);

  const messages = useMemo(() => chatOrder((q.data?.pages ?? []).map((p) => p.items)), [q.data]);
  const last = messages[messages.length - 1];

  useEffect(() => {
    if (last && chat && chat.unreadCount > 0 && !markRead.isPending)
      markRead.mutate({ id, lastReadMessageId: last.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id, chat?.unreadCount]);

  const replyOpen = chat?.replyEligible ?? true;
  const resolved = chat?.status === 'RESOLVED';

  const doSend = () => {
    const body = text.trim();
    if (!body || send.isPending) return;
    send.mutate(
      { text: body, requestId: requestId.current },
      {
        onSuccess: (res) => {
          if (res.outcome === 'failed') {
            Alert.alert('Not sent', res.errorMessage ?? 'WhatsApp did not accept the message.');
            return;
          }
          if (res.outcome === 'uncertain')
            Alert.alert('Not sure it was sent', 'Check the chat before sending it again.');
          setText('');
          requestId.current = newRequestId();
        },
        onError: (e) => Alert.alert('Could not send', e.message),
      },
    );
  };

  let body: React.ReactElement;
  if (q.isPending) body = <QueryLoading query={q}><View /></QueryLoading>;
  else if (hasReadError(q))
    body = (
      <View style={styles.center}>
        <Text muted>{q.error?.message}</Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  else
    body = (
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.list}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
      >
        {q.hasNextPage ? (
          <Button
            title="Load earlier messages"
            variant="outline"
            loading={q.isFetchingNextPage}
            onPress={() => void q.fetchNextPage()}
          />
        ) : null}
        {messages.length === 0 ? (
          <Text muted style={{ textAlign: 'center' }}>
            No messages yet.
          </Text>
        ) : null}
        {messages.map((m, i) => (
          <View key={m.id}>
            {newDay(messages[i - 1]?.timestamp, m.timestamp) ? (
              <Text variant="caption" muted style={styles.day}>
                {formatDate(m.timestamp)}
              </Text>
            ) : null}
            <Bubble m={m} />
          </View>
        ))}
      </ScrollView>
    );

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ paddingTop: insets.top + space[4], paddingHorizontal: space[4] }}>
        <PageHeader
          title={chat ? chatTitle(chat) : 'Chat'}
          subtitle={chat?.customerPhone ?? undefined}
          onBack={router.canGoBack() ? () => router.back() : () => router.replace('/whatsapp' as never)}
          right={
            chat ? (
              <PressableScale
                onPress={() => resolve.mutate(!resolved)}
                accessibilityRole="button"
                accessibilityLabel={resolved ? 'Reopen chat' : 'Mark chat resolved'}
                style={styles.resolve}
              >
                <Feather name={resolved ? 'rotate-ccw' : 'check-circle'} size={18} color={colors.primary} />
                <Text variant="caption" color={colors.primary}>
                  {resolved ? 'Reopen' : 'Resolve'}
                </Text>
              </PressableScale>
            ) : undefined
          }
        />
      </View>
      <View style={{ flex: 1 }}>{body}</View>
      {!replyOpen ? (
        <View style={styles.window}>
          <Text variant="caption" color={tone.warning.fg}>
            The 24-hour reply window is closed. You can reply once the customer messages again. To
            start a chat with an approved template, use the web inbox.
          </Text>
        </View>
      ) : null}
      <View style={[styles.composer, { paddingBottom: insets.bottom + space[2] }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          editable={replyOpen}
          multiline
          placeholder={replyOpen ? 'Type a message' : 'Reply window closed'}
          placeholderTextColor={colors.inkMuted}
          style={[styles.input, !replyOpen && { opacity: 0.5 }]}
          accessibilityLabel="Message"
        />
        <PressableScale
          onPress={doSend}
          disabled={!replyOpen || !text.trim() || send.isPending}
          accessibilityRole="button"
          accessibilityLabel="Send"
          style={[styles.sendBtn, (!replyOpen || !text.trim() || send.isPending) && { opacity: 0.4 }]}
        >
          <Feather name="send" size={18} color={colors.primaryForeground} />
        </PressableScale>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#efeae2' },
  list: { padding: space[3], gap: 2 },
  center: { padding: space[6], gap: space[3], alignItems: 'center' },
  day: { textAlign: 'center', marginVertical: space[2] },
  bubbleRow: { flexDirection: 'row', marginVertical: 2 },
  mine: { justifyContent: 'flex-end' },
  theirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: radius.lg, paddingHorizontal: 10, paddingVertical: 6, gap: 4 },
  bubbleMine: { backgroundColor: '#d9fdd3' },
  bubbleTheirs: { backgroundColor: '#ffffff' },
  photo: { width: 220, height: 220, borderRadius: radius.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
  resolve: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8 },
  window: { backgroundColor: '#fff5c4', paddingHorizontal: space[4], paddingVertical: space[2] },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: space[3],
    paddingTop: space[2],
    backgroundColor: colors.card,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.inkDeep,
    fontSize: 15,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
