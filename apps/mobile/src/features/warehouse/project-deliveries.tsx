/** Inside the Dispatch step: the warehouse deliveries of this project's orders and where each stands. */
import { StyleSheet, View } from 'react-native';
import { Badge } from '@/components/ui/badge';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { deliveryState } from './warehouse-helpers';
import { useProjectDeliveries } from './use-warehouse';

const BADGE = { success: 'success', warning: 'warning', neutral: 'neutral' } as const;

export function ProjectDeliveries({ projectId }: { projectId: string }) {
  const q = useProjectDeliveries(projectId);
  // No access to deliveries (or an older server): show nothing rather than an error.
  if (q.isPending || q.isError) return null;
  const items = q.data.items;
  return (
    <View style={styles.card}>
      <Text variant="section" color={colors.inkDeep}>
        Warehouse deliveries
      </Text>
      {items.length === 0 ? (
        <Text muted>No delivery for this project yet.</Text>
      ) : (
        items.map((d) => {
          const state = deliveryState(d);
          const all = d.lines.reduce((n, l) => n + l.expected, 0);
          const set = d.lines.reduce((n, l) => n + l.reserved, 0);
          const sent = d.lines.reduce((n, l) => n + l.delivered, 0);
          return (
            <View key={d.id} style={styles.row}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text color={colors.inkDeep}>
                  {d.number} · {d.salesOrderNumber}
                </Text>
                <Text variant="caption" color={colors.inkMuted}>
                  {d.status === 'DONE'
                    ? `${formatQty(sent)} sent${d.doneBy ? ` by ${d.doneBy.name}` : ''}`
                    : `${formatQty(set)} of ${formatQty(all)} set aside`}
                </Text>
              </View>
              <Badge label={state.label} t={BADGE[state.tone]} />
            </View>
          );
        })
      )}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[1] },
});
