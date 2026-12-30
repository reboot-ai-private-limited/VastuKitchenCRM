/** The list under one Warehouse tab: the orders' receipts or deliveries, or the returns. */
import type { ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { isPartialReceipt } from '@vastu/contracts';
import type { DeliveryDto, ReceiptDto, ReturnKind, StockReturnDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { ApiError } from '@/lib/api/client';
import { listDeliveries, listReceipts, listReturns } from '@/lib/api/endpoints/warehouse';
import { formatDay } from '@/lib/format';
import { softTick } from '@/lib/haptics';
import { leftoverLines, pickNote } from './cut-helpers';
import { useCancelReturn, usePagedList } from './use-warehouse';

type Paged = ReturnType<typeof usePagedList<unknown>>;

/** Loading, error, nothing found and "Show more", the same for every list. */
function ListShell({ q, empty, children }: { q: Paged; empty: string; children: ReactNode }) {
  if (q.isPending) {
    return (
      <QueryLoading query={q}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={120} />
        ))}
      </QueryLoading>
    );
  }
  if (hasReadError(q)) {
    return (
      <View style={{ alignItems: 'center', gap: space[3] }}>
        <Text muted style={{ textAlign: 'center' }}>
          {q.error?.message}
        </Text>
        <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
      </View>
    );
  }
  if (!q.data?.pages[0]?.items.length) return <EmptyState icon="check-circle" message={empty} />;
  return (
    <>
      {children}
      {q.hasNextPage ? (
        <Button title="Show more" variant="outline" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} />
      ) : null}
    </>
  );
}

export function ReceiptList({
  query,
  empty,
  onReceive,
  onReturn,
}: {
  query: string;
  empty: string;
  onReceive: (r: ReceiptDto) => void;
  onReturn: (orderId: string) => void;
}) {
  const q = usePagedList('receipts', query, listReceipts, true);
  return (
    <ListShell q={q} empty={empty}>
      {q.data?.pages.flatMap((p) => p.items).map((r) => (
        <Card
          key={r.id}
          title={r.vendorName ?? r.purchaseOrderNumber}
          tag={isPartialReceipt(r) ? 'Partially Received' : r.status === 'DONE' ? 'Received' : r.status === 'CANCELLED' ? 'Cancelled' : r.directTo ? 'For a customer' : null}
          meta={`${r.number} · ${r.purchaseOrderNumber}${r.directTo ? ` · ${r.directTo.customerName}` : ''}`}
          lines={r.lines.map((l) => `${l.label} · ${formatQty(r.status === 'DONE' ? l.received : l.expected)} ${l.unit ?? ''}`)}
          action={r.status === 'READY' ? 'Receive' : r.status === 'DONE' ? 'Return' : null}
          outline={r.status === 'DONE'}
          onPress={() => (r.status === 'DONE' ? onReturn(r.purchaseOrderId) : onReceive(r))}
        />
      ))}
    </ListShell>
  );
}

export function DeliveryList({
  query,
  empty,
  onSend,
  onReturn,
  onLeftover,
}: {
  query: string;
  empty: string;
  onSend: (d: DeliveryDto) => void;
  onReturn: (orderId: string) => void;
  /** Left out: this person may not save leftovers. */
  onLeftover?: ((d: DeliveryDto) => void) | undefined;
}) {
  const q = usePagedList('deliveries', query, listDeliveries, true);
  return (
    <ListShell q={q} empty={empty}>
      {q.data?.pages.flatMap((p) => p.items).map((d) => {
        const done = d.status === 'DONE';
        const tag =
          d.status === 'DONE'
            ? 'Delivered'
            : d.status === 'CANCELLED'
              ? 'Cancelled'
              : d.availability === 'READY'
                ? null
                : d.availability === 'PARTIAL'
                  ? 'Part ready'
                  : 'Waiting for stock';
        return (
          <Card
            key={d.id}
            title={d.customerName ?? d.salesOrderNumber}
            tag={tag}
            meta={`${d.number} · ${d.salesOrderNumber}`}
            lines={d.lines.map((l) =>
              done
                ? `${l.label} · ${formatQty(l.delivered)} ${l.unit ?? ''}`
                : `${l.label} · ${formatQty(l.reserved)} of ${formatQty(l.expected)} ${l.unit ?? ''}${pickNote(l) ? `\n${pickNote(l)}` : ''}`,
            )}
            action={d.status === 'READY' ? 'Send' : done ? 'Return' : null}
            outline={done}
            disabled={d.status === 'READY' && d.availability === 'WAITING'}
            onPress={() => (done ? onReturn(d.salesOrderId) : onSend(d))}
            alert={d.early ? `Sent early by ${d.early.by}: ${d.early.reason}` : null}
            extra={
              onLeftover && leftoverLines(d).length ? { title: 'Save leftover', onPress: () => onLeftover(d) } : null
            }
          />
        );
      })}
    </ListShell>
  );
}

export function ReturnList({ query, kind }: { query: string; kind: ReturnKind }) {
  const q = usePagedList('returns', query, listReturns, true);
  const cancel = useCancelReturn();

  const undo = (r: StockReturnDto) =>
    Alert.alert('Cancel this entry?', `${r.number} will be undone and the stock put back as it was.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Yes, undo it',
        style: 'destructive',
        onPress: () =>
          cancel.mutate(r.id, {
            onSuccess: softTick,
            onError: (e) => Alert.alert('Could not cancel', e instanceof ApiError ? e.message : 'Could not reach the server.'),
          }),
      },
    ]);

  return (
    <ListShell q={q} empty="No returns found.">
      {q.data?.pages.flatMap((p) => p.items).map((r) => (
        <Card
          key={r.id}
          title={r.partyName}
          tag={r.status === 'CANCELLED' ? 'Cancelled' : null}
          meta={[r.number, r.orderNumber, formatDay(r.at.slice(0, 10)), r.projectName].filter(Boolean).join(' · ')}
          lines={r.lines.map(
            (l) =>
              `${l.label} · ${formatQty(l.quantity)} ${l.unit ?? ''}` +
              (l.damaged > 0 ? ` (${formatQty(l.damaged)} damaged)` : '') +
              (l.location ? ` · ${kind === 'CUSTOMER' ? 'into' : 'from'} ${l.location}` : ''),
          )}
          note={[r.reason, r.replacementNumber ? `Replacement ${r.replacementNumber}` : null].filter(Boolean).join(' · ')}
          action={r.status === 'DONE' ? 'Cancel entry' : null}
          outline
          disabled={cancel.isPending}
          onPress={() => undo(r)}
        />
      ))}
    </ListShell>
  );
}

function Card({
  title,
  tag,
  meta,
  lines,
  note,
  action,
  outline,
  disabled,
  onPress,
  extra,
  alert,
}: {
  title: string;
  tag: string | null;
  meta: string;
  lines: string[];
  note?: string;
  action: string | null;
  outline?: boolean;
  disabled?: boolean;
  onPress: () => void;
  extra?: { title: string; onPress: () => void } | null;
  alert?: string | null;
}) {
  const shown = lines.slice(0, 4);
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text color={colors.inkDeep} numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {tag ? <Badge label={tag} t={tag === 'Received' || tag === 'Delivered' ? 'success' : 'warning'} /> : null}
      </View>
      <Text variant="caption" color={colors.inkMuted} numberOfLines={2}>
        {meta}
      </Text>
      <View style={{ gap: 2 }}>
        {shown.map((l, i) => (
          <Text key={i} variant="caption" color={colors.inkDeep} numberOfLines={4}>
            {l}
          </Text>
        ))}
        {lines.length > shown.length ? (
          <Text variant="caption" color={colors.inkMuted}>
            + {lines.length - shown.length} more
          </Text>
        ) : null}
        {note ? (
          <Text variant="caption" color={colors.inkMuted}>
            {note}
          </Text>
        ) : null}
      </View>
      {alert ? (
        <Text variant="caption" color={colors.destructive}>
          {alert}
        </Text>
      ) : null}
      {action ? (
        <Button title={action} variant={outline ? 'outline' : undefined} onPress={onPress} disabled={disabled} fullWidth />
      ) : null}
      {extra ? <Button title={extra.title} variant="ghost" onPress={extra.onPress} fullWidth /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
