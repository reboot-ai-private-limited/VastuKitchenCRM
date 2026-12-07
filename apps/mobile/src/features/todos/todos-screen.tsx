import { QueryRefreshNotice, QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import type React from 'react';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TODO_BUCKETS, type MyTodoDto, type TodoBucket } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space, tone, type Tone } from '@/constants/theme';
import { BottomBar } from '@/features/projects/bottom-bar';
import { SlidingSwitch } from '@/features/projects/sliding-switch';
import { useHiddenTabBack } from '@/hooks/use-hidden-tab-back';
import { useSession } from '@/lib/auth/session';
import { TodoRow } from './todo-row';
import { useMyTodos } from './use-todos';

const BUCKET_META: Record<TodoBucket, { label: string; tone: Tone }> = {
  OVERDUE: { label: 'Overdue', tone: 'danger' },
  TODAY: { label: 'Due today', tone: 'warning' },
  UPCOMING: { label: 'Upcoming', tone: 'info' },
  NO_DATE: { label: 'No due date', tone: 'neutral' },
};

/** A to-do with the project it belongs to, for lists that span projects. */
export function CompactTodoRow({
  todo,
  flat = false,
  divider = false,
}: {
  todo: MyTodoDto;
  flat?: boolean;
  divider?: boolean;
}) {
  const row = <TodoRow todo={todo} context={`${todo.project.name} · ${todo.listName}`} />;
  if (flat) return <View style={divider ? styles.rowDivider : undefined}>{row}</View>;
  return <Card style={styles.todoCard}>{row}</Card>;
}

export function TodosScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const onBack = useHiddenTabBack('todos');
  const isAdmin = user?.role === 'ADMIN';
  const [filter, setFilter] = useState<'open' | 'all' | 'done'>('open');
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const q = useMyTodos(filter, isAdmin ? scope : 'mine');

  const openCount = useMemo(
    () => (q.data ?? []).filter((t) => t.completed === null).length,
    [q.data],
  );

  const grouped = useMemo(() => {
    const items = q.data ?? [];
    if (filter !== 'open') return [];
    return TODO_BUCKETS.map((bucket) => ({
      bucket,
      meta: BUCKET_META[bucket],
      items: items.filter((t) => t.bucket === bucket),
    })).filter((g) => g.items.length > 0);
  }, [q.data, filter]);

  let content: React.ReactElement;
  if (q.isPending) {
    content = (
      <QueryLoading query={q}><View>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.skeletonRow, i > 0 && styles.rowDivider]}>
            <Skeleton height={18} width="65%" />
            <Skeleton height={14} width="45%" />
          </View>
        ))}
      </View></QueryLoading>
    );
  } else if (hasReadError(q)) {
    content = (
      <View style={styles.errorWrap}>
        <Text muted style={{ textAlign: 'center' }}>
          {q.error?.message}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  } else if ((q.data ?? []).length === 0) {
    content = (
      <EmptyState
        icon="check-square"
        message={
          filter === 'done'
            ? 'No completed to-dos yet.'
            : isAdmin && scope === 'all'
              ? 'No open to-dos across projects.'
              : 'No open to-dos assigned to you.'
        }
      />
    );
  } else if (filter !== 'open') {
    content = (
      <View>
        {(q.data ?? []).map((todo, idx) => (
          <CompactTodoRow key={todo.id} todo={todo} flat divider={idx > 0} />
        ))}
      </View>
    );
  } else {
    content = (
      <View style={{ gap: space[4] }}>
        {grouped.map((group) => (
          <View key={group.bucket}>
            <View style={styles.sectionHeader}>
              <Text
                variant="label"
                color={group.bucket === 'OVERDUE' ? tone.danger.fg : colors.inkDeep}
                style={styles.sectionTitle}
              >
                {group.meta.label}
              </Text>
              <Text
                variant="caption"
                color={group.bucket === 'OVERDUE' ? tone.danger.fg : colors.inkMuted}
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {group.items.length}
              </Text>
            </View>
            {group.items.map((todo, idx) => (
              <CompactTodoRow key={todo.id} todo={todo} flat divider={idx > 0} />
            ))}
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.stickyHeader, { paddingTop: insets.top + space[4] }]}>
        <PageHeader
          title={isAdmin && scope === 'all' ? 'All to-dos' : 'My to-dos'}
          subtitle={q.data && filter !== 'done' ? `${openCount} open` : 'Tasks across your projects'}
          onBack={onBack}
        />
        {isAdmin ? (
          <SlidingSwitch
            options={[
              { value: 'mine' as const, label: 'Mine' },
              { value: 'all' as const, label: 'Everyone' },
            ]}
            value={scope}
            onChange={setScope}
          />
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: space[6], flexGrow: 1 }}
        refreshControl={
          <PullRefresh onRefresh={() => q.refetch()} />
        }
      >
        <QueryRefreshNotice query={q} />

        {content}
      </ScrollView>

      <BottomBar>
        <SlidingSwitch
          options={[
            { value: 'open' as const, label: 'Open' },
            { value: 'all' as const, label: 'All' },
            { value: 'done' as const, label: 'Done' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </BottomBar>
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
  segmentedBar: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    backgroundColor: colors.muted,
    borderRadius: radius.lg,
    padding: 3,
    gap: 2,
  },
  segment: {
    minHeight: 34,
    paddingHorizontal: space[4],
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontFamily: font.medium },
  segmentTextActive: { fontFamily: font.semibold },
  todoCard: {
    padding: 0,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[4],
    paddingTop: space[3],
    paddingBottom: space[2],
    backgroundColor: colors.pageSoft,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  sectionTitle: {
    fontFamily: font.semibold,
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
});
