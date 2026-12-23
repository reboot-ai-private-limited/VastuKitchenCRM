/** Warehouse → Cut pieces: the leftover lengths, and what can be done with each. */
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { CUT_PIECE_STATUS_LABEL, DEFAULT_MATRIX, type CutPieceDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { formatQty } from '@/features/stock/stock-helpers';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { listCutPieces } from '@/lib/api/endpoints/warehouse';
import { useSession } from '@/lib/auth/session';
import { cutAccess, parseFeet } from './cut-helpers';
import { AddPieceSheet, PieceSheet, type PieceAction } from './cut-piece-sheets';
import { usePagedList } from './use-warehouse';
import { queryOf } from './warehouse-helpers';

const ACTIONS: { action: PieceAction; label: string }[] = [
  { action: 'cut', label: 'Cut' },
  { action: 'correct', label: 'Correct' },
  { action: 'move', label: 'Move' },
  { action: 'remove', label: 'Remove' },
];

export function CutPiecesScreen() {
  const { user } = useSession();
  const perms = useMyPermissions();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const row = user && user.role !== 'CUSTOMER' ? (perms.data ?? DEFAULT_MATRIX[user.role]) : null;
  const access = row ? cutAccess(row) : null;
  const [search, setSearch] = useState('');
  const [min, setMin] = useState('');
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState<'CUT' | 'LEFTOVER' | null>(null);
  const [acting, setActing] = useState<{ piece: CutPieceDto; action: PieceAction } | null>(null);
  const typed = useDebouncedValue(search.trim());
  const minLength = useDebouncedValue(parseFeet(min) ?? undefined);
  const query = queryOf({ status: all ? undefined : 'AVAILABLE', search: typed, minLength });
  const q = usePagedList('cut-pieces', query, listCutPieces, !!access?.view);
  const pieces = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space[4], paddingBottom: space[8], paddingHorizontal: space[4], gap: space[3] }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<PullRefresh onRefresh={() => qc.refetchQueries({ queryKey: ['warehouse'], type: 'active' })} />}
      >
        <PageHeader title="Cut pieces" subtitle="Leftover lengths you can use again" onBack={router.canGoBack() ? () => router.back() : undefined} />
        {!access?.view ? (
          <EmptyState icon="lock" message="You don’t have access to cut pieces. Ask your Admin." />
        ) : (
          <>
            {access.edit ? (
              <View style={styles.row}>
                <Button title="Cut a bar" onPress={() => setAdding('CUT')} />
                <Button title="Add leftover" variant="outline" onPress={() => setAdding('LEFTOVER')} />
              </View>
            ) : null}
            <Input placeholder="Search code, product, SO, customer" value={search} onChangeText={setSearch} autoCorrect={false} />
            <View style={styles.row}>
              <Chip label="Available" active={!all} onPress={() => setAll(false)} />
              <Chip label="All" active={all} onPress={() => setAll(true)} />
              <View style={{ flex: 1 }}>
                <Input placeholder="Min length (ft)" value={min} onChangeText={setMin} keyboardType="decimal-pad" />
              </View>
            </View>

            {q.isPending ? (
              [0, 1, 2].map((i) => <Skeleton key={i} height={110} />)
            ) : q.isError ? (
              <View style={{ alignItems: 'center', gap: space[3] }}>
                <Text muted style={{ textAlign: 'center' }}>
                  {q.error.message}
                </Text>
                <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
              </View>
            ) : pieces.length === 0 ? (
              <EmptyState icon="scissors" message="No pieces found." />
            ) : (
              pieces.map((p) => (
                <View key={p.id} style={styles.card}>
                  <View style={styles.row}>
                    <Text color={colors.inkDeep} style={styles.title}>
                      {p.code} · {formatQty(p.length)} ft
                    </Text>
                    {p.status !== 'AVAILABLE' ? <Badge label={CUT_PIECE_STATUS_LABEL[p.status]} t="neutral" /> : null}
                  </View>
                  <Text color={colors.inkDeep}>{p.label}</Text>
                  <Text variant="caption" color={colors.inkMuted}>
                    {[p.variantCode, p.location, p.orderNumber, p.customerName, p.projectName, p.note].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={styles.row}>
                    {access.edit && p.status === 'AVAILABLE'
                      ? ACTIONS.map((a) => (
                          <Button key={a.action} title={a.label} size="sm" variant={a.action === 'cut' ? 'outline' : 'ghost'} onPress={() => setActing({ piece: p, action: a.action })} />
                        ))
                      : null}
                    <Button title="History" size="sm" variant="ghost" onPress={() => setActing({ piece: p, action: 'history' })} />
                  </View>
                </View>
              ))
            )}
            {q.hasNextPage ? (
              <Button title="Show more" variant="outline" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} />
            ) : null}
          </>
        )}
      </ScrollView>
      {adding ? <AddPieceSheet source={adding} onClose={() => setAdding(null)} /> : null}
      {acting ? <PieceSheet piece={acting.piece} action={acting.action} onClose={() => setActing(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] },
  card: { gap: space[1], padding: space[3], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.cardBorder, backgroundColor: colors.card },
  title: { flex: 1, fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
});
