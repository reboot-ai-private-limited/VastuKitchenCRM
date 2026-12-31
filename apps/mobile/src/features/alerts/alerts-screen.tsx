import { QueryRefreshNotice, QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import type React from 'react';
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack, useCanGoBack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AssistantActionStatus, NotificationDto, RoleName } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { SlidingSwitch } from '@/features/projects/sliding-switch';
import { NetworkError, request } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { timeAgo } from '@/lib/format';
import { routeFor } from './route-for';
import {
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  useUnreadCount,
} from './use-notifications';

type AgentLog = {
  id: string;
  at: string;
  by: string;
  actions: { status: AssistantActionStatus; summary: string; beforeSummary?: string; afterSummary?: string }[];
};

const agentStatusText: Record<AssistantActionStatus, string> = {
  SUCCEEDED: 'Done',
  FAILED: 'Could not complete this action.',
  SKIPPED: 'Action was skipped.',
  PENDING_APPROVAL: 'Waiting for approval.',
  UNKNOWN: 'Could not confirm what happened.',
};

function AgentLogs() {
  const logs = useInfiniteQuery({
    queryKey: ['assistant', 'logs'],
    queryFn: ({ pageParam, signal }) => request<AgentLog[]>('GET', `/assistant/logs?page=${pageParam}`, undefined, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => last.length === 30 ? pages.length + 1 : undefined,
  });
  return (
    <FlatList
      data={logs.data?.pages.flat() ?? []}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <View style={styles.flatRow}>
          <View style={{ flex: 1, gap: space[1] }}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Vaastu Agent ? {item.by}</Text>
              <Text variant="caption" color={colors.inkMuted}>{timeAgo(item.at)}</Text>
            </View>
            {item.actions.map((action, index) => (
              <View key={index}>
                <Text style={styles.bodyText}>{action.status === 'SUCCEEDED' ? action.summary : agentStatusText[action.status]}</Text>
                {action.beforeSummary ? <Text variant="caption" muted>Before: {action.beforeSummary}</Text> : null}
                {action.afterSummary ? <Text variant="caption" muted>After: {action.afterSummary}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      )}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      ListEmptyComponent={logs.isPending ? <QueryLoading query={logs}><Skeleton height={56} /></QueryLoading> : hasReadError(logs) ? (
        <View style={styles.errorWrap}><Text muted>Could not load agent logs.</Text><Button title="Retry" variant="outline" onPress={() => void logs.refetch()} /></View>
      ) : <EmptyState icon="activity" message="No agent actions yet." />}
      ListFooterComponent={<><QueryRefreshNotice query={logs} />{logs.isFetchNextPageError ? <Button title="Retry loading more" variant="ghost" onPress={() => void logs.fetchNextPage()} /> : undefined}</>}
      onEndReached={() => { if (logs.hasNextPage && !logs.isFetchingNextPage && !logs.isFetchNextPageError) void logs.fetchNextPage(); }}
      refreshControl={<PullRefresh onRefresh={() => logs.refetch()} />}
    />
  );
}

/** Phrase older stage-age alerts in past tense so they never look like current stage age. */
function formatAlertBody(n: NotificationDto): string {
  const ageMs = Date.now() - Date.parse(n.createdAt);
  if (!Number.isNaN(ageMs) && ageMs >= 86_400_000) {
    const match = n.body.match(/^(.*?) has been in (.+?) for ([^.]+)\.?$/i);
    if (match) {
      return `${match[1]} had been in ${match[2]} for ${match[3]} when this alert was sent.`;
    }
  }
  return n.body;
}

function AlertRow({ n, role }: { n: NotificationDto; role?: RoleName }) {
  const router = useRouter();
  const markRead = useMarkRead();
  const unread = n.readAt === null;
  const [reason, setReason] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const body = formatAlertBody(n);

  const retryMarkRead = () => {
    setReadError(null);
    markRead.mutate(n.id, {
      onError: () => setReadError('Could not mark as read.'),
    });
  };

  return (
    <PressableScale
      onPress={() => {
        if (n.type === 'EMPLOYEE_ROLE_CHANGED' || n.type === 'EMPLOYEE_DEPARTMENT_CHANGED') {
          if (unread) retryMarkRead();
          return;
        }
        const href = routeFor(n.ref, role);
        if (!href) {
          setReason(n.ref ? 'Your role cannot open this item.' : 'This alert has nothing to open.');
          return;
        }
        setReason(null);
        setReadError(null);
        if (unread) {
          markRead.mutate(n.id, {
            onError: () => setReadError('Could not mark as read.'),
          });
        }
        router.push(href);
      }}
      scaleTo={0.99}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'Unread: ' : ''}${n.title}. ${body}`}
      style={[styles.flatRow, unread && styles.unreadRow]}
    >
      <View style={[styles.dot, unread && styles.dotUnread]} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={styles.titleRow}>
          <Text
            color={colors.inkDeep}
            style={[styles.title, unread && styles.titleUnread]}
            numberOfLines={1}
          >
            {n.title}
          </Text>
          <Text variant="caption" color={colors.inkMuted} style={styles.time}>
            {timeAgo(n.createdAt)}
          </Text>
        </View>
        <Text color={unread ? colors.inkDeep : colors.inkMuted} style={styles.bodyText} numberOfLines={n.type.startsWith('EMPLOYEE_') ? undefined : 2}>
          {body}
        </Text>
        {reason ? (
          <Text variant="caption" color={colors.destructive} accessibilityLiveRegion="polite">
            {reason}
          </Text>
        ) : null}
        {readError ? (
          <View style={styles.retryRow} accessibilityLiveRegion="polite">
            <Text variant="caption" color={colors.destructive}>
              {readError}
            </Text>
            <PressableScale onPress={retryMarkRead} hitSlop={8}>
              <Text variant="caption" color={colors.primaryPressed} style={{ fontFamily: font.semibold }}>
                Retry
              </Text>
            </PressableScale>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

export function AlertsScreen({ standalone = false }: { standalone?: boolean }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { user } = useSession();
  const [selected, setSelected] = useState<'all' | 'read' | 'unread' | 'agent'>('all');
  const isAdmin = user?.role === 'ADMIN';
  const view = selected === 'agent' && !isAdmin ? 'all' : selected;
  const q = useNotifications(view === 'agent' ? 'all' : view);
  const unreadQ = useUnreadCount();
  const markAll = useMarkAllRead();
  const unreadCount = unreadQ.data ?? 0;
  const hasUnread = unreadCount > 0 || (q.data?.some((n) => n.readAt === null) ?? false);

  const unreadLabel = unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread';
  const viewOptions = [
    { value: 'all', label: 'All' },
    { value: 'read', label: 'Read' },
    { value: 'unread', label: unreadLabel },
    ...(isAdmin ? [{ value: 'agent', label: 'Agent logs' } as const] : []),
  ] as const;

  let body: React.ReactElement | undefined;
  if (q.isPending) {
    body = (
      <QueryLoading query={q}><View>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.skeletonRow, i > 0 && styles.divider]}>
            <Skeleton height={16} width="50%" />
            <Skeleton height={14} width="82%" />
          </View>
        ))}
      </View></QueryLoading>
    );
  } else if (hasReadError(q)) {
    body = (
      <View style={styles.errorWrap}>
        <Text muted style={{ textAlign: 'center' }}>
          {q.error instanceof NetworkError
            ? q.error?.message
            : 'Could not load alerts. Try again.'}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  } else if ((q.data ?? []).length === 0) {
    body = (
      <EmptyState
        icon="bell"
        message={
          view === 'unread'
            ? 'No unread alerts.'
            : view === 'read'
              ? 'No read alerts yet.'
              : 'You are all caught up.'
        }
      />
    );
  }

  return (
    <View style={styles.root}>
      {standalone ? <Stack.Screen options={{ headerShown: false }} /> : null}
      <View style={[styles.stickyHeader, { paddingTop: insets.top + space[4] }]}>
        <PageHeader
          title={standalone ? 'Notifications' : 'Alerts'}
          subtitle={
            unreadQ.data === undefined
              ? 'Updates on your work'
              : unreadCount > 0
                ? `${unreadCount} unread`
                : 'You are all caught up'
          }
          onBack={standalone && canGoBack ? () => router.back() : undefined}
          right={
            hasUnread && view !== 'agent' ? (
              <Button
                title="Mark all read"
                variant="ghost"
                size="sm"
                loading={markAll.isPending}
                onPress={() => markAll.mutate()}
              />
            ) : null
          }
        />
        <SlidingSwitch options={viewOptions} value={view} onChange={setSelected} />
      </View>

      {view === 'agent' ? <AgentLogs /> : <FlatList
        data={q.data ?? []}
        keyExtractor={(n) => n.id}
        renderItem={({ item }) => <AlertRow n={item} role={user?.role} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={body}
        ListFooterComponent={
          <><QueryRefreshNotice query={q} />{q.isFetchingNextPage ? (
            <View style={styles.footer}>
              <Skeleton height={56} />
            </View>
          ) : q.isFetchNextPageError ? (
            <PressableScale
              onPress={() => void q.fetchNextPage()}
              accessibilityRole="button"
              style={styles.loadMoreError}
            >
              <Text variant="caption" color={colors.inkMuted}>
                Couldn’t load more
              </Text>
              <Text variant="caption" color={colors.primaryPressed} style={{ fontFamily: font.semibold }}>
                · Retry
              </Text>
            </PressableScale>
          ) : undefined}</>
        }
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + space[8] }}
        onEndReached={() =>
          q.hasNextPage && !q.isFetchingNextPage && !q.isFetchNextPageError && void q.fetchNextPage()
        }
        onEndReachedThreshold={0.5}
        refreshControl={
          <PullRefresh onRefresh={() => Promise.all([q.refetch(), unreadQ.refetch()])} />
        }
      />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.card },
  stickyHeader: {
    backgroundColor: colors.card,
    paddingHorizontal: space[4],
    paddingBottom: space[3],
    gap: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  standaloneBar: {
    backgroundColor: colors.card,
    paddingHorizontal: space[4],
    paddingTop: space[1],
    paddingBottom: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  flatRow: {
    flexDirection: 'row',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    backgroundColor: colors.card,
    minHeight: hit,
  },
  unreadRow: {
    backgroundColor: colors.primarySoft,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: radius.full,
    marginTop: 7,
    backgroundColor: 'transparent',
  },
  dotUnread: {
    backgroundColor: colors.primary,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  title: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: font.medium,
  },
  titleUnread: {
    fontFamily: font.semibold,
  },
  time: {
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    marginTop: 2,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  skeletonRow: {
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    gap: space[2],
  },
  errorWrap: {
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[8],
    paddingHorizontal: space[4],
  },
  footer: {
    padding: space[4],
  },
  loadMoreError: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: hit,
    paddingHorizontal: space[4],
  },
});
