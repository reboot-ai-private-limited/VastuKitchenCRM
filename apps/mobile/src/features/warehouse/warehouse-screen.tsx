import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MATRIX, type DeliveryDto, type ReceiptDto, type ReturnKind } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { colors, space } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useSession } from '@/lib/auth/session';
import { cutAccess } from './cut-helpers';
import { AddPieceSheet } from './cut-piece-sheets';
import { FilterSheet } from './filter-sheet';
import { ReturnSheet } from './return-sheet';
import { useFilterChoices, useReadyDeliveries, useReadyReceipts } from './use-warehouse';
import { DeliverSheet, ReceiveSheet } from './warehouse-sheets';
import { filterCount, movesAccess, queryOf, warehouseAccess, type ListFilters } from './warehouse-helpers';
import { DeliveryList, ReceiptList, ReturnList } from './warehouse-lists';

type Tab = 'receipts' | 'deliveries';

export function WarehouseScreen() {
  const { user } = useSession();
  const perms = useMyPermissions();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const row = user && user.role !== 'CUSTOMER' ? (perms.data ?? DEFAULT_MATRIX[user.role]) : null;
  const access = row ? warehouseAccess(row) : null;
  const cuts = row ? cutAccess(row) : null;
  const [leftover, setLeftover] = useState<DeliveryDto | null>(null);
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab: Tab = picked ?? (access?.receipts ? 'receipts' : 'deliveries');

  // The waiting counts on the two tabs, whatever is being filtered.
  const receipts = useReadyReceipts(!!access?.receipts);
  const deliveries = useReadyDeliveries(!!access?.deliveries);
  const [receiving, setReceiving] = useState<ReceiptDto | null>(null);
  const [delivering, setDelivering] = useState<DeliveryDto | null>(null);

  const [returns, setReturns] = useState(false);
  const [status, setStatus] = useState('READY');
  const [picks, setPicks] = useState<ListFilters>({});
  const [search, setSearch] = useState('');
  const typed = useDebouncedValue(search.trim()) || undefined;
  const [filtering, setFiltering] = useState(false);
  const [returning, setReturning] = useState<{ kind: ReturnKind; orderId: string | null } | null>(null);
  // Receive takes goods back from customers; Deliver sends them back to vendors.
  const kind: ReturnKind = tab === 'receipts' ? 'CUSTOMER' : 'VENDOR';
  const choices = useFilterChoices(returns ? kind : tab, filtering);
  const filters: ListFilters = { ...picks, search: typed };
  const count = filterCount(picks) + (!returns && status !== 'READY' ? 1 : 0);
  const narrowed = count > 0 || !!typed;
  // Another tab or type has its own customers, vendors and statuses.
  const reset = () => {
    setPicks({});
    setStatus('READY');
    setSearch('');
  };
  const query = queryOf(
    returns
      ? { kind, ...filters }
      : { status: status || undefined, sortOrder: status === 'READY' ? 'asc' : 'desc', ...filters },
  );
  const party = (tab === 'receipts') === returns ? 'Customer' : 'Vendor';
  const order = (tab === 'receipts') === returns ? 'SO' : 'PO';
  const empty = narrowed
    ? 'Nothing matches these filters.'
    : tab === 'receipts'
      ? 'Nothing waiting to be received.'
      : 'Nothing waiting to be sent.';

  if (!access?.any && !cuts?.view) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + space[4], paddingHorizontal: space[4] }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <PageHeader title="Warehouse" onBack={router.canGoBack() ? () => router.back() : undefined} />
        <EmptyState icon="lock" message="You don’t have access to the Warehouse. Ask your Admin." />
      </View>
    );
  }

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
        keyboardShouldPersistTaps="handled"
        refreshControl={<PullRefresh onRefresh={() => qc.refetchQueries({ queryKey: ['warehouse'], type: 'active' })} />}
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

        {cuts?.view ? (
          <Button title="Cut pieces" variant="outline" onPress={() => router.push('/warehouse/cut-pieces' as Href)} fullWidth />
        ) : null}

        {access?.receipts && access.deliveries ? (
          <View style={styles.chips}>
            <Chip
              label={`Receive${receipts.data ? ` (${receipts.data.total})` : ''}`}
              active={tab === 'receipts'}
              onPress={() => {
                setPicked('receipts');
                reset();
              }}
            />
            <Chip
              label={`Deliver${deliveries.data ? ` (${deliveries.data.total})` : ''}`}
              active={tab === 'deliveries'}
              onPress={() => {
                setPicked('deliveries');
                reset();
              }}
            />
          </View>
        ) : null}

        {access?.any ? (
          <>
            <View style={styles.chips}>
              <Chip
                label={tab === 'receipts' ? 'From vendor' : 'To customer'}
                active={!returns}
                onPress={() => {
                  setReturns(false);
                  reset();
                }}
              />
              <Chip
                label={tab === 'receipts' ? 'Customer returns' : 'Vendor returns'}
                active={returns}
                onPress={() => {
                  setReturns(true);
                  reset();
                }}
              />
            </View>

            <View style={styles.searchRow}>
              <View style={{ flex: 1 }}>
                <Input placeholder={`Search ${order}, name, product`} value={search} onChangeText={setSearch} autoCorrect={false} />
              </View>
              <Button title={count ? `Filters (${count})` : 'Filters'} variant="outline" onPress={() => setFiltering(true)} />
            </View>

            {returns ? <Button title="New return" onPress={() => setReturning({ kind, orderId: null })} fullWidth /> : null}

            {returns ? (
              <ReturnList query={query} kind={kind} />
            ) : tab === 'receipts' ? (
              <ReceiptList
                query={query}
                empty={empty}
                onReceive={setReceiving}
                onReturn={(orderId) => setReturning({ kind: 'VENDOR', orderId })}
              />
            ) : (
              <DeliveryList
                query={query}
                empty={empty}
                onSend={setDelivering}
                onReturn={(orderId) => setReturning({ kind: 'CUSTOMER', orderId })}
            onLeftover={cuts?.leftover ? setLeftover : undefined}
              />
            )}
          </>
        ) : null}
      </ScrollView>

      {receiving ? <ReceiveSheet receipt={receiving} onClose={() => setReceiving(null)} /> : null}
      {leftover ? <AddPieceSheet source="DELIVERY" delivery={leftover} onClose={() => setLeftover(null)} /> : null}
      {delivering ? <DeliverSheet delivery={delivering} onClose={() => setDelivering(null)} /> : null}
      {returning ? <ReturnSheet kind={returning.kind} orderId={returning.orderId} onClose={() => setReturning(null)} /> : null}
      {filtering ? (
        <FilterSheet
          filters={filters}
          choices={choices.data}
          party={party}
          statuses={
            returns
              ? null
              : [
                  { value: 'READY', label: 'Waiting' },
                  ...(tab === 'receipts' ? [{ value: 'PARTIAL', label: 'Partially Received' }] : []),
                  { value: tab === 'receipts' ? 'FULL' : 'DONE', label: tab === 'receipts' ? 'Received' : 'Delivered' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                  { value: '', label: 'All' },
                ]
          }
          status={status}
          onStatus={setStatus}
          onChange={(patch) => setPicks((p) => ({ ...p, ...patch }))}
          onClear={reset}
          onClose={() => setFiltering(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
