import { Feather } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CatalogVariantDto } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { ApiError } from '@/lib/api/client';
import { newRequestId } from '@/lib/request-id';
import { formatQty } from '@/features/stock/stock-helpers';
import { useCreateTransfer, useLocations, useWarehouseCatalog } from './use-warehouse';
import { moveProblem, movesAccess, type MoveLine } from './warehouse-helpers';

/** Move stock from one location to another inside the store. No prices anywhere on this screen. */
export function MoveStockScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const perms = useMyPermissions().data;
  const locations = useLocations(true);
  const create = useCreateTransfer();
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<MoveLine[]>([]);
  const [note, setNote] = useState('');
  const requestId = useRef(newRequestId());
  const catalog = useWarehouseCatalog(search, from ?? undefined, !!from);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/warehouse' as never));
  if (perms && !movesAccess(perms)) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + space[4], paddingHorizontal: space[4] }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title="Move stock" onBack={back} />
        <EmptyState icon="lock" message="You can't move stock. Ask your Admin." />
      </View>
    );
  }

  const name = (id: string | null) =>
    (locations.data ?? []).find((l) => l.id === id)?.fullName ?? (locations.data ?? []).find((l) => l.id === id)?.name;
  const problem = moveProblem(from, to, lines);
  const picked = new Set(lines.map((l) => l.variantId));

  const add = (v: CatalogVariantDto) =>
    setLines((ls) => [
      ...ls,
      { variantId: v.variantId, label: v.label, unit: v.unit, available: v.atLocation ?? v.free, quantity: '' },
    ]);
  const setQty = (id: string, quantity: string) =>
    setLines((ls) => ls.map((l) => (l.variantId === id ? { ...l, quantity } : l)));

  const submit = () => {
    if (problem || !from || !to) return;
    create.mutate(
      {
        fromLocationId: from,
        toLocationId: to,
        note: note.trim() || null,
        lines: lines.map((l) => ({ variantId: l.variantId, quantity: Number(l.quantity) })),
        requestId: requestId.current,
      },
      {
        onSuccess: (t) => {
          Alert.alert('Moved', `${t.number}: ${t.lines.length} product${t.lines.length === 1 ? '' : 's'} moved.`);
          setLines([]);
          setNote('');
          requestId.current = newRequestId();
        },
        onError: (e) =>
          Alert.alert('Could not move it', e instanceof ApiError ? e.message : 'Check your connection and try again.'),
      },
    );
  };

  const picker = (label: string, value: string | null, set: (id: string) => void) => (
    <View style={{ gap: space[1] }}>
      <Text variant="label" color={colors.inkDeep}>
        {label}
      </Text>
      <View style={styles.wrap}>
        {(locations.data ?? []).map((l) => (
          <Chip key={l.id} label={l.fullName ?? l.name} active={value === l.id} onPress={() => set(l.id)} />
        ))}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + space[4],
          paddingBottom: insets.bottom + space[8],
          paddingHorizontal: space[4],
          gap: space[3],
        }}
      >
        <PageHeader title="Move stock" subtitle="From one location to another" onBack={back} />
        {picker('From', from, (id) => {
          setFrom(id);
          setLines([]);
        })}
        {picker('To', to, setTo)}

        {from ? (
          <View style={{ gap: space[2] }}>
            <Text variant="label" color={colors.inkDeep}>
              Add products (free stock in {name(from)})
            </Text>
            <View style={styles.search}>
              <Feather name="search" size={16} color={colors.inkMuted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search name or code"
                placeholderTextColor={colors.inkMuted}
                style={styles.searchInput}
                accessibilityLabel="Search products"
              />
            </View>
            {(catalog.data ?? [])
              .filter((v) => !picked.has(v.variantId))
              .map((v) => (
                <PressableScale
                  key={v.variantId}
                  onPress={() => add(v)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${v.label}`}
                  style={styles.result}
                >
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={2} color={colors.inkDeep}>
                      {v.label}
                    </Text>
                    <Text variant="caption" muted>
                      {v.code} · {formatQty(v.atLocation ?? v.free)} {v.unit ?? ''} free here
                    </Text>
                  </View>
                  <Feather name="plus-circle" size={20} color={colors.primary} />
                </PressableScale>
              ))}
            {catalog.data && catalog.data.length === 0 ? (
              <Text variant="caption" muted>
                Nothing with free stock here{search ? ' for that search' : ''}.
              </Text>
            ) : null}
          </View>
        ) : (
          <Text variant="caption" muted>
            Pick where the stock comes from, then add products.
          </Text>
        )}

        {lines.length > 0 ? (
          <View style={{ gap: space[2] }}>
            <Text variant="label" color={colors.inkDeep}>
              Moving
            </Text>
            {lines.map((l) => (
              <View key={l.variantId} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} color={colors.inkDeep}>
                    {l.label}
                  </Text>
                  <Text variant="caption" muted>
                    Up to {formatQty(l.available)} {l.unit ?? ''}
                  </Text>
                </View>
                <TextInput
                  value={l.quantity}
                  onChangeText={(t) => setQty(l.variantId, t)}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.qty}
                  accessibilityLabel={`Quantity of ${l.label}`}
                />
                <PressableScale
                  onPress={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${l.label}`}
                  style={{ padding: 8 }}
                >
                  <Feather name="x" size={18} color={colors.inkMuted} />
                </PressableScale>
              </View>
            ))}
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Note (optional)"
              placeholderTextColor={colors.inkMuted}
              style={styles.noteInput}
              accessibilityLabel="Note"
            />
          </View>
        ) : null}

        {lines.length > 0 && problem ? (
          <Text variant="caption" color={colors.inkMuted}>
            {problem}
          </Text>
        ) : null}
        <Button title="Move stock" loading={create.isPending} disabled={!!problem} onPress={submit} fullWidth />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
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
  },
  searchInput: { flex: 1, color: colors.inkDeep, fontSize: 15, paddingVertical: 8 },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  qty: {
    width: 80,
    minHeight: 44,
    textAlign: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.inkDeep,
    fontSize: 16,
  },
  noteInput: {
    minHeight: 44,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    color: colors.inkDeep,
    backgroundColor: colors.card,
  },
});
