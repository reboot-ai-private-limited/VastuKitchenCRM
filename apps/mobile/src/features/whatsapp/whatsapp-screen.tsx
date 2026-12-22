import { Feather } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WhatsappConversationDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { useSession } from '@/lib/auth/session';
import { timeAgo } from '@/lib/format';
import { chatTitle, previewText, seesTeamChats } from './whatsapp-helpers';
import { useWhatsappChats, useWhatsappOwnerOptions } from './use-whatsapp';

type Status = 'OPEN' | 'RESOLVED' | 'ALL';

function ChatRow({ c, showOwner }: { c: WhatsappConversationDto; showOwner: boolean }) {
  const router = useRouter();
  const unread = c.unreadCount > 0;
  const about = [c.phoneLabel, showOwner && c.leadId ? (c.ownerName ?? 'Unassigned') : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <PressableScale
      onPress={() => router.push(`/whatsapp/${c.id}` as Href)}
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${chatTitle(c)}`}
      style={styles.row}
    >
      <View style={styles.rowTop}>
        <Text numberOfLines={1} color={colors.inkDeep} style={[styles.name, unread && styles.bold]}>
          {chatTitle(c)}
        </Text>
        {c.lastMessageAt ? (
          <Text variant="caption" muted>
            {timeAgo(c.lastMessageAt)}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowTop}>
        <Text numberOfLines={1} muted={!unread} color={unread ? colors.inkDeep : undefined} style={{ flex: 1 }}>
          {c.lastMessageDirection === 'OUTBOUND' ? 'You: ' : ''}
          {previewText(c.lastMessageType, c.lastMessageText)}
        </Text>
        {unread ? <Badge label={String(c.unreadCount)} t="success" /> : null}
      </View>
      {about || c.contactMatchStatus !== 'MATCHED' || c.status === 'RESOLVED' ? (
        <View style={styles.tags}>
          {c.contactMatchStatus === 'UNMATCHED' ? <Badge label="Unknown number" t="warning" /> : null}
          {c.status === 'RESOLVED' ? <Badge label="Resolved" t="neutral" /> : null}
          {about ? (
            <Text variant="caption" muted numberOfLines={1}>
              {about}
            </Text>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
}

export function WhatsappScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useSession();
  const isAdmin = user?.role === 'ADMIN';
  const team = seesTeamChats(user?.role, user?.isLead);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('OPEN');
  const [view, setView] = useState<'mine' | 'all'>('all');
  const [owner, setOwner] = useState<string | undefined>();
  const options = useWhatsappOwnerOptions(team);
  const q = useWhatsappChats({
    search,
    status,
    // The Admin has no "mine"; everyone else sends it and the server keeps to what they may see.
    view: isAdmin ? undefined : view,
    owner: view === 'mine' ? undefined : owner,
  });
  const chats = q.data ?? [];

  let body: React.ReactElement | null = null;
  if (q.isPending) {
    body = (
      <QueryLoading query={q}>
        <View style={{ gap: 12, padding: space[4] }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={64} />
          ))}
        </View>
      </QueryLoading>
    );
  } else if (hasReadError(q)) {
    body = (
      <View style={styles.center}>
        <Text muted style={{ textAlign: 'center' }}>
          {q.error?.message}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  } else if (chats.length === 0) {
    body = <EmptyState icon="message-circle" message="No chats here." />;
  }

  return (
    <View style={styles.root}>
      <View style={{ paddingTop: insets.top + space[4], paddingHorizontal: space[4] }}>
        <PageHeader
          title="WhatsApp"
          subtitle="Customer chats"
          onBack={router.canGoBack() ? () => router.back() : undefined}
        />
        <View style={styles.search}>
          <Feather name="search" size={16} color={colors.inkMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name or number"
            placeholderTextColor={colors.inkMuted}
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel="Search chats"
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="Open" active={status === 'OPEN'} onPress={() => setStatus('OPEN')} />
          <Chip label="Resolved" active={status === 'RESOLVED'} onPress={() => setStatus('RESOLVED')} />
          <Chip label="All chats" active={status === 'ALL'} onPress={() => setStatus('ALL')} />
        </ScrollView>
        {!isAdmin && team ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="All chats I can see" active={view === 'all'} onPress={() => setView('all')} />
            <Chip label="My leads only" active={view === 'mine'} onPress={() => setView('mine')} />
          </ScrollView>
        ) : null}
        {team && view === 'all' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="Everyone" active={!owner} onPress={() => setOwner(undefined)} />
            {options.data?.seesUnassigned ? (
              <Chip label="Unassigned" active={owner === 'unassigned'} onPress={() => setOwner('unassigned')} />
            ) : null}
            <Chip label="Unknown numbers" active={owner === 'unknown'} onPress={() => setOwner('unknown')} />
            {options.data?.salespeople.map((p) => (
              <Chip key={p.id} label={p.name} active={owner === p.id} onPress={() => setOwner(p.id)} />
            ))}
          </ScrollView>
        ) : null}
      </View>
      {body ?? (
        <FlatList
          data={chats}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => <ChatRow c={item} showOwner={team} />}
          onEndReached={() => q.hasNextPage && void q.fetchNextPage()}
          onRefresh={() => void q.refetch()}
          refreshing={q.isRefetching && !q.isFetchingNextPage}
          contentContainerStyle={{ paddingBottom: insets.bottom + space[6] }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginTop: space[2],
  },
  searchInput: { flex: 1, color: colors.inkDeep, fontSize: 15, paddingVertical: 8 },
  chips: { gap: 8, paddingVertical: 4 },
  row: {
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16 },
  bold: { fontWeight: '700' },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  center: { padding: space[6], gap: space[3], alignItems: 'center' },
});
