/** On Production and Dispatch to-dos: what the project ordered and how much has been delivered. */
import { StyleSheet, View } from 'react-native';
import { SO_STATUS_LABEL } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { useProjectOrderStatus } from './use-warehouse';

export function OrderStatus({ projectId }: { projectId: string }) {
  const q = useProjectOrderStatus(projectId);
  // No access (or an older server): show nothing rather than an error.
  if (q.isPending || q.isError) return null;
  const { orders, outstanding } = q.data;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="section" color={colors.inkDeep} style={{ flex: 1 }}>
          Sales order delivery
        </Text>
        {orders.some((o) => o.status !== 'QUOTATION') ? <Badge label={outstanding ? 'Not fully delivered' : 'Fully delivered'} t={outstanding ? 'warning' : 'success'} /> : null}
      </View>
      {orders.length === 0 ? <Text muted>No sales order for this project yet.</Text> : null}
      {orders.map((order) => (
        <View key={order.id} style={{ gap: space[1] }}>
          <Text color={colors.inkDeep}>
            {order.number} · {SO_STATUS_LABEL[order.status]}
          </Text>
          {order.lines.map((l, i) => (
            <View key={i} style={styles.head}>
              <Text variant="caption" color={colors.inkDeep} style={{ flex: 1 }}>
                {l.label}
              </Text>
              <Text variant="caption" color={colors.inkMuted}>
                {formatQty(l.delivered)} of {formatQty(l.ordered)} {l.unit ?? ''}
                {l.delivered >= l.ordered ? ' · done' : l.ready > 0 ? ` · ${formatQty(l.ready)} ready` : ' · waiting'}
              </Text>
            </View>
          ))}
          {order.early.map((e) => (
            <Text key={e.deliveryNumber} variant="caption" color={colors.destructive}>
              Sent early: {e.deliveryNumber} by {e.by}. {e.reason}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], padding: space[3], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.cardBorder, backgroundColor: colors.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
