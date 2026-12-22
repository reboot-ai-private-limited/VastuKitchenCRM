import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DEFAULT_MATRIX, type DeliveryDto, type ReceiptDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { formatQty } from '@/features/stock/stock-helpers';
import { useSession } from '@/lib/auth/session';
import { DeliverSheet, ReceiveSheet } from './warehouse-sheets';
import { movesAccess, warehouseAccess } from './warehouse-helpers';
import { useReadyDeliveries, useReadyReceipts } from './use-warehouse';

type Tab = 'receipts' | 'deliveries';

export function WarehouseScreen() {
  const { user } = useSession();
  const perms = useMyPermissions();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const row = user && user.role !== 'CUSTOMER' ? (perms.data ?? DEFAULT_MATRIX[user.role]) : null;
  const access = row ? warehouseAccess(row) : null;
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (access?.receipts ? 'receipts' : 'deliveries');

  const receipts = useReadyReceipts(!!access?.receipts);
  const deliveries = useReadyDeliveries(!!access?.deliveries);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const [delivering, setDelivering] = useState<DeliveryDto | null>(null);

  if (!access?.any) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + space[4], paddingHorizontal: space[4] }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title="Warehouse" onBack={router.canGoBack() ? () => router.back() : undefined} />
        <EmptyState icon="lock" message="You don’t have access to the Warehouse. Ask your Admin." />
      </View>
    );
  }

  const q = tab === 'receipts' ? receipts : deliveries;
  const items = tab === 'receipts' ? (receipts.data?.items ?? []) : (deliveries.data?.items ?? []);

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + space[4],
          paddingBottom: space[8],
          paddingHorizontal: space[4],
          gap: space[3],
        }}
        refreshControl={<PullRefresh onRefresh={() => q.refetch()} />}
      >
        <PageHeader
          title="Warehouse"
          subtitle="Goods to receive and goods to send"
          onBack={router.canGoBack() ? () => router.back() : undefined}
        />

        {row && movesAccess(row) ? (
          <Button
            title="Move stock between locations"
            variant="outline"
            onPress={() => router.push('/warehouse/move' as Href)}
            fullWidth
          />
        ) : null}

        {access.receipts && access.deliveries ? (
          <View style={styles.chips}>
            <Chip
              label={`Receive${receipts.data ? ` (${receipts.data.total})` : ''}`}
              active={tab === 'receipts'}
              onPress={() => setPicked('receipts')}
            />
            <Chip
              label={`Deliver${deliveries.data ? ` (${deliveries.data.total})` : ''}`}
              active={tab === 'deliveries'}
              onPress={() => setPicked('deliveries')}
            />
          </View>
        ) : null}

        {q.isPending ? (
          <QueryLoading query={q}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={120} />
            ))}
          </QueryLoading>
        ) : hasReadError(q) ? (
          <View style={{ alignItems: 'center', gap: space[3] }}>
            <Text muted style={{ textAlign: 'center' }}>
              {q.error?.message}
            </Text>
            <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon="check-circle"
            message={tab === 'receipts' ? 'Nothing waiting to be received.' : 'Nothing waiting to be sent.'}
          />
        ) : tab === 'receipts' ? (
          receipts.data!.items.map((r) => (
            <Card
              key={r.id}
              title={r.vendorName ?? r.purchaseOrderNumber}
              tag={r.directTo ? 'For a customer' : null}
              meta={`${r.number} · ${r.purchaseOrderNumber}${r.directTo ? ` · ${r.directTo.customerName}` : ''}`}
              lines={r.lines.map((l) => `${l.label} · ${formatQty(l.expected)} ${l.unit ?? ''}`)}
              action="Receive"
              onPress={() => setReceiving(r)}
            />
          ))
        ) : (
          deliveries.data!.items.map((d) => (
            <Card
              key={d.id}
              title={d.customerName ?? d.salesOrderNumber}
              tag={d.availability === 'READY' ? null : d.availability === 'PARTIAL' ? 'Part ready' : 'Waiting for stock'}
              meta={`${d.number} · ${d.salesOrderNumber}`}
              lines={d.lines.map((l) => `${l.label} · ${formatQty(l.reserved)} of ${formatQty(l.expected)} ${l.unit ?? ''}`)}
              action="Send"
              disabled={d.availability === 'WAITING'}
              onPress={() => setDelivering(d)}
            />
          ))
        )}
      </ScrollView>

      {receiving ? <ReceiveSheet receipt={receiving} onClose={() => setReceiving(null)} /> : null}
      {delivering ? <DeliverSheet delivery={delivering} onClose={() => setDelivering(null)} /> : null}
    </View>
  );
}

function Card({
  title,
  tag,
  meta,
  lines,
  action,
  disabled,
  onPress,
}: {
  title: string;
  tag: string | null;
  meta: string;
  lines: string[];
  action: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const shown = lines.slice(0, 4);
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text color={colors.inkDeep} numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {tag ? <Badge label={tag} t="warning" /> : null}
      </View>
      <Text variant="caption" color={colors.inkMuted} numberOfLines={1}>
        {meta}
      </Text>
      <View style={{ gap: 2 }}>
        {shown.map((l, i) => (
          <Text key={i} variant="caption" color={colors.inkDeep} numberOfLines={1}>
            {l}
          </Text>
        ))}
        {lines.length > shown.length ? (
          <Text variant="caption" color={colors.inkMuted}>
            + {lines.length - shown.length} more
          </Text>
        ) : null}
      </View>
      <Button title={action} onPress={onPress} disabled={disabled} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chips: { flexDirection: 'row', gap: space[2] },
  card: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flex: 1, fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
});
