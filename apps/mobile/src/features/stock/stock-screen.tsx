import type React from 'react';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StockItemDto, StockMovementType } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, QueryRefreshNotice, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space, tone, type Tone } from '@/constants/theme';
import { ItemSheet } from './item-sheet';
import { MovementSheet, type MovementTarget } from './movement-sheet';
import { formatQty, LEVEL_META } from './stock-helpers';
import { MovementButtons } from './stock-parts';
import { useStockAccess, useStockItems, useStockSummary } from './use-stock';

export function StockScreen() {
  const access = useStockAccess();
  if (!access.view) return <StockUnavailable loading={access.loading} />;
  return <StockList canEdit={access.edit} />;
}

export function StockUnavailable({ loading }: { loading: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, styles.blocked, { paddingTop: insets.top + space[4] }]}>
      <PageHeader
        title="Stock"
        onBack={router.canGoBack() ? () => router.back() : undefined}
      />
      {loading ? (
        <Skeleton height={72} />
      ) : (
        <EmptyState icon="lock" message="You don’t have access to Stock. Ask your Admin." />
      )}
    </View>
  );
}

function useDebounced(value: string, ms = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function CountTile({
  label,
  value,
  t,
  active,
  onPress,
}: {
  label: string;
  value: number | undefined;
  t: Tone;
  active?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <Text variant="counter" color={tone[t].fg} style={styles.tabular}>
        {value ?? '–'}
      </Text>
      <Text variant="caption" color={tone[t].fg} numberOfLines={1}>
        {label}
      </Text>
    </>
  );
  const style = [
    styles.tile,
    { backgroundColor: tone[t].bg, borderColor: active ? tone[t].fg : tone[t].bg },
  ];
  if (!onPress) {
    return (
      <View style={style} accessible accessibilityLabel={`${label}: ${value ?? 'loading'}`}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={`${label}: ${value ?? 'loading'}`}
      accessibilityState={{ selected: !!active }}
      style={style}
    >
      {body}
    </PressableScale>
  );
}

function ItemCard({
  item,
  canEdit,
  onOpen,
  onMove,
}: {
  item: StockItemDto;
  canEdit: boolean;
  onOpen: () => void;
  onMove: (type: StockMovementType) => void;
}) {
  const level = LEVEL_META[item.level];
  return (
    <View style={styles.card}>
      <PressableScale
        onPress={onOpen}
        accessibilityLabel={`${item.name}, ${formatQty(item.quantity)} ${item.unit}, ${level.label}. Open history`}
        style={styles.cardTop}
      >
        <View style={styles.cardText}>
          <Text color={colors.inkDeep} numberOfLines={2} style={styles.name}>
            {item.name}
          </Text>
          <Text variant="caption" color={colors.inkMuted} numberOfLines={1}>
            {item.category ?? 'No category'}
          </Text>
          <Badge
            label={item.archived ? 'Archived' : level.label}
            t={item.archived ? 'neutral' : level.tone}
          />
        </View>
        <View style={styles.qtyBlock}>
          <Text
            variant="counter"
            color={item.level === 'OUT' ? tone.danger.fg : colors.inkDeep}
            style={styles.tabular}
          >
            {formatQty(item.quantity)}
          </Text>
          <Text variant="caption" color={colors.inkMuted}>
            {item.unit}
          </Text>
        </View>
        <Feather name="chevron-right" size={16} color={colors.inkMuted} />
      </PressableScale>
      {canEdit && !item.archived ? (
        <MovementButtons itemName={item.name} onPress={onMove} />
      ) : null}
    </View>
  );
}

function StockList({ canEdit }: { canEdit: boolean }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | undefined>();
  const [lowOnly, setLowOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [movement, setMovement] = useState<MovementTarget | null>(null);
  const term = useDebounced(search.trim());

  const summary = useStockSummary(true);
  const q = useStockItems({ search: term, category, lowOnly, includeArchived }, true);
  const categories = summary.data?.categories ?? [];
  const filtered = !!term || !!category || lowOnly;

  const showAll = () => {
    setSearch('');
    setCategory(undefined);
    setLowOnly(false);
  };

  let empty: React.ReactElement;
  if (q.isPending) {
    empty = (
      <QueryLoading query={q}>
        <View style={{ gap: space[3] }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={132} />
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
    empty = (
      <EmptyState
        icon="package"
        message={
          filtered
            ? 'No items match.'
            : canEdit
              ? 'No stock items yet. Press Add to create the first one.'
              : 'No stock items yet.'
        }
      />
    );
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={[styles.stickyBar, { paddingTop: insets.top + space[4] }]}>
        <PageHeader
          title="Stock"
          subtitle="What is in the store right now"
          onBack={router.canGoBack() ? () => router.back() : undefined}
          right={
            canEdit ? (
              <PressableScale
                onPress={() => setAdding(true)}
                accessibilityLabel="Add item"
                style={styles.addBtn}
              >
                <Feather name="plus" size={16} color={colors.primaryForeground} />
                <Text variant="label" color={colors.primaryForeground}>
                  Add
                </Text>
              </PressableScale>
            ) : null
          }
        />
        <View style={styles.searchBox}>
          <Feather name="search" size={16} color={colors.inkMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search items"
            placeholderTextColor={colors.inkMuted}
            accessibilityLabel="Search items"
            returnKeyType="search"
            autoCorrect={false}
            style={styles.searchInput}
          />
          {search ? (
            <PressableScale
              onPress={() => setSearch('')}
              accessibilityLabel="Clear search"
              hitSlop={12}
            >
              <Feather name="x" size={16} color={colors.inkMuted} />
            </PressableScale>
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chips}
        >
          <Chip
            label="All"
            active={!category && !lowOnly}
            onPress={() => {
              setCategory(undefined);
              setLowOnly(false);
            }}
          />
          <Chip label="Low only" active={lowOnly} onPress={() => setLowOnly((v) => !v)} />
          {categories.map((c) => (
            <Chip
              key={c}
              label={c}
              active={category === c}
              onPress={() => setCategory(category === c ? undefined : c)}
            />
          ))}
          <Chip
            label="Show archived"
            active={includeArchived}
            onPress={() => setIncludeArchived((v) => !v)}
          />
        </ScrollView>
      </View>

      <FlatList
        data={hasReadError(q) ? [] : (q.data ?? [])}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => (
          <ItemCard
            item={item}
            canEdit={canEdit}
            onOpen={() =>
              router.push({ pathname: '/stock/[id]', params: { id: item.id } } as unknown as Href)
            }
            onMove={(type) => setMovement({ item, type })}
          />
        )}
        ListHeaderComponent={
          <View style={{ gap: space[3] }}>
            <View style={styles.tiles}>
              <CountTile label="Items" value={summary.data?.total} t="accent" onPress={showAll} />
              {/* The server counts items with nothing left as low too. */}
              <CountTile
                label="Low or out"
                value={summary.data?.low}
                t="warning"
                active={lowOnly}
                onPress={() => setLowOnly((v) => !v)}
              />
              <CountTile label="Out of stock" value={summary.data?.out} t="danger" />
            </View>
            <QueryRefreshNotice query={q} />
          </View>
        }
        ListHeaderComponentStyle={{ marginBottom: space[3] }}
        ItemSeparatorComponent={() => <View style={{ height: space[3] }} />}
        ListEmptyComponent={empty}
        ListFooterComponent={
          q.isFetchingNextPage ? (
            <View style={{ paddingTop: space[3] }}>
              <Skeleton height={72} />
            </View>
          ) : q.isFetchNextPageError ? (
            <Button
              title="Retry loading more"
              variant="outline"
              onPress={() => void q.fetchNextPage()}
            />
          ) : undefined
        }
        contentContainerStyle={{
          flexGrow: 1,
          padding: space[4],
          paddingBottom: insets.bottom + space[8],
        }}
        keyboardShouldPersistTaps="handled"
        onEndReached={() =>
          q.hasNextPage && !q.isFetchingNextPage && !q.isFetchNextPageError && void q.fetchNextPage()
        }
        onEndReachedThreshold={0.5}
        refreshControl={
          <PullRefresh onRefresh={() => Promise.all([q.refetch(), summary.refetch()])} />
        }
      />

      {adding ? <ItemSheet categories={categories} onClose={() => setAdding(false)} /> : null}
      {movement ? <MovementSheet target={movement} onClose={() => setMovement(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  blocked: { paddingHorizontal: space[4], gap: space[4] },
  stickyBar: {
    gap: space[2],
    paddingHorizontal: space[4],
    paddingBottom: space[1],
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: hit,
    paddingHorizontal: space[4],
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: hit,
    paddingHorizontal: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.pageSoft,
  },
  searchInput: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 15,
    color: colors.inkDeep,
    paddingVertical: space[2],
  },
  chips: { gap: space[2] },
  tiles: { flexDirection: 'row', gap: space[2] },
  tile: {
    flex: 1,
    minHeight: 76,
    justifyContent: 'center',
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.xl,
    borderWidth: 1.5,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: space[3],
    gap: space[3],
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  cardText: { flex: 1, gap: 2 },
  name: { fontSize: 16, lineHeight: 22, fontFamily: font.semibold },
  qtyBlock: { alignItems: 'flex-end', maxWidth: '40%' },
  errorWrap: { alignItems: 'center', gap: space[3], paddingVertical: space[8] },
});
