import type React from 'react';
import { useState } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StockItemDto, StockMovementDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone } from '@/constants/theme';
import { ApiError } from '@/lib/api/client';
import { formatDate, formatINR, formatTime } from '@/lib/format';
import { ItemSheet } from './item-sheet';
import { MovementSheet, type MovementTarget } from './movement-sheet';
import {
  formatQty,
  LEVEL_META,
  MOVEMENT_META,
  signedQty,
  withUnit,
} from './stock-helpers';
import { MOVEMENT_ICON, MovementButtons } from './stock-parts';
import { StockUnavailable } from './stock-screen';
import {
  useSaveStockItem,
  useStockAccess,
  useStockItem,
  useStockMovements,
  useStockSummary,
} from './use-stock';

export function StockItemScreen() {
  const access = useStockAccess();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!access.view) return <StockUnavailable loading={access.loading} />;
  return <ItemHistory id={id} canEdit={access.edit} />;
}

function MovementRow({ movement, unit }: { movement: StockMovementDto; unit: string }) {
  const meta = MOVEMENT_META[movement.type];
  const t = tone[meta.tone];
  const when = `${formatDate(movement.createdAt)}, ${formatTime(movement.createdAt)}`;
  return (
    <View style={styles.movement}>
      <View style={[styles.movementIcon, { backgroundColor: t.bg }]}>
        <Feather name={MOVEMENT_ICON[movement.type]} size={16} color={t.fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" color={colors.inkDeep}>
          {meta.label}
        </Text>
        {movement.note ? <Text color={colors.inkDeep}>{movement.note}</Text> : null}
        <Text variant="caption" color={colors.inkMuted}>
          {movement.by?.name ?? 'Staff'} · {when}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text color={t.fg} style={styles.delta}>
          {signedQty(movement.type, movement.quantity)}
        </Text>
        <Text variant="caption" color={colors.inkMuted} style={styles.tabular}>
          Left {formatQty(movement.balanceAfter)} {unit}
        </Text>
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text variant="caption" color={colors.inkMuted}>
        {label}
      </Text>
      <Text variant="label" color={colors.inkDeep} style={styles.tabular}>
        {value}
      </Text>
    </View>
  );
}

function ItemHeader({
  item,
  canEdit,
  onMove,
}: {
  item: StockItemDto;
  canEdit: boolean;
  onMove: (target: MovementTarget) => void;
}) {
  const level = LEVEL_META[item.level];
  const save = useSaveStockItem();

  const setArchived = (archived: boolean) =>
    save.mutate(
      { id: item.id, body: { archived } },
      {
        onError: (e) =>
          Alert.alert(
            archived ? 'Could not archive' : 'Could not restore',
            e instanceof ApiError ? e.message : 'Check your connection and try again.',
          ),
      },
    );

  const confirmArchive = () =>
    Alert.alert(
      `Archive ${item.name}?`,
      'It leaves the list and takes no stock in or out until restored. Its history stays.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Archive', style: 'destructive', onPress: () => setArchived(true) },
      ],
    );

  return (
    <View style={{ gap: space[3] }}>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={{ flex: 1 }}>
            <Text variant="caption" color={colors.inkMuted}>
              In stock
            </Text>
            <Text
              color={item.level === 'OUT' ? tone.danger.fg : colors.inkDeep}
              style={styles.heroQty}
            >
              {withUnit(item.quantity, item.unit)}
            </Text>
          </View>
          <Badge
            label={item.archived ? 'Archived' : level.label}
            t={item.archived ? 'neutral' : level.tone}
          />
        </View>
        <View style={styles.facts}>
          <Fact label="Low stock at" value={withUnit(item.minLevel, item.unit)} />
          <Fact
            label={`Rate per ${item.unit}`}
            value={item.rate === null ? 'Not set' : formatINR(item.rate)}
          />
        </View>
        {canEdit && !item.archived ? (
          <MovementButtons itemName={item.name} onPress={(type) => onMove({ item, type })} />
        ) : null}
        {canEdit ? (
          <Button
            title={item.archived ? 'Restore item' : 'Archive item'}
            variant={item.archived ? 'default' : 'ghost'}
            loading={save.isPending}
            onPress={item.archived ? () => setArchived(false) : confirmArchive}
            fullWidth
          />
        ) : null}
      </View>
      <Text variant="section" color={colors.inkDeep} accessibilityRole="header">
        History
      </Text>
    </View>
  );
}

function ItemHistory({ id, canEdit }: { id: string; canEdit: boolean }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const itemQ = useStockItem(id, true);
  const q = useStockMovements(id, true);
  const summary = useStockSummary(canEdit);
  const [editing, setEditing] = useState(false);
  const [movement, setMovement] = useState<MovementTarget | null>(null);
  const item = itemQ.data ?? null;

  let empty: React.ReactElement;
  if (q.isPending) {
    empty = (
      <QueryLoading query={q}>
        <View style={{ gap: space[2] }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={64} />
          ))}
        </View>
      </QueryLoading>
    );
  } else if (hasReadError(q)) {
    empty = (
      <View style={styles.errorWrap}>
        <Text muted accessibilityRole="alert" style={{ textAlign: 'center' }}>
          {q.error?.message}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  } else {
    empty = <EmptyState icon="clock" message="Nothing recorded yet." />;
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={[styles.stickyBar, { paddingTop: insets.top + space[4] }]}>
        <PageHeader
          title={item?.name ?? 'Stock item'}
          subtitle={item ? (item.category ?? 'No category') : undefined}
          onBack={router.canGoBack() ? () => router.back() : undefined}
          right={
            canEdit && item ? (
              <PressableScale
                onPress={() => setEditing(true)}
                accessibilityLabel="Edit item"
                style={styles.editBtn}
              >
                <Feather name="edit-2" size={18} color={colors.inkDeep} />
              </PressableScale>
            ) : null
          }
        />
      </View>

      {item ? (
        <FlatList
          data={hasReadError(q) ? [] : (q.data ?? [])}
          keyExtractor={(m) => m.id}
          renderItem={({ item: m }) => <MovementRow movement={m} unit={item.unit} />}
          ListHeaderComponent={
            <ItemHeader item={item} canEdit={canEdit} onMove={setMovement} />
          }
          ListHeaderComponentStyle={{ marginBottom: space[2] }}
          ItemSeparatorComponent={() => <View style={{ height: space[2] }} />}
          ListEmptyComponent={empty}
          ListFooterComponent={
            q.isFetchingNextPage ? (
              <View style={{ paddingTop: space[2] }}>
                <Skeleton height={64} />
              </View>
            ) : q.isFetchNextPageError ? (
              <Button
                title="Retry loading more"
                variant="outline"
                onPress={() => void q.fetchNextPage()}
              />
            ) : (
              <QueryRefreshNotice query={q} />
            )
          }
          contentContainerStyle={{ padding: space[4], paddingBottom: insets.bottom + space[8] }}
          onEndReached={() =>
            q.hasNextPage &&
            !q.isFetchingNextPage &&
            !q.isFetchNextPageError &&
            void q.fetchNextPage()
          }
          onEndReachedThreshold={0.5}
          refreshControl={
            <PullRefresh onRefresh={() => Promise.all([itemQ.refetch(), q.refetch()])} />
          }
        />
      ) : (
        <View style={{ padding: space[4], gap: space[3] }}>
          {itemQ.isPending ? (
            <QueryLoading query={itemQ}>
              <Skeleton height={180} />
            </QueryLoading>
          ) : itemQ.isError ? (
            <View style={styles.errorWrap}>
              <Text muted accessibilityRole="alert">
                {itemQ.error.message}
              </Text>
              <Button title="Retry" variant="outline" onPress={() => void itemQ.refetch()} />
            </View>
          ) : (
            <EmptyState icon="package" message="This item no longer exists." />
          )}
        </View>
      )}

      {editing && item ? (
        <ItemSheet
          item={item}
          categories={summary.data?.categories ?? []}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {movement ? <MovementSheet target={movement} onClose={() => setMovement(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  stickyBar: {
    paddingHorizontal: space[4],
    paddingBottom: space[3],
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  editBtn: {
    width: hit,
    height: hit,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: space[4],
    gap: space[3],
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  heroQty: {
    fontSize: 32,
    lineHeight: 42,
    fontFamily: font.semibold,
    fontVariant: ['tabular-nums'],
  },
  facts: { flexDirection: 'row', gap: space[3] },
  fact: {
    flex: 1,
    gap: 2,
    padding: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.muted,
  },
  movement: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  movementIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  delta: { fontSize: 17, lineHeight: 22, fontFamily: font.semibold, fontVariant: ['tabular-nums'] },
  tabular: { fontVariant: ['tabular-nums'] },
  errorWrap: { alignItems: 'center', gap: space[3], paddingVertical: space[8] },
});
