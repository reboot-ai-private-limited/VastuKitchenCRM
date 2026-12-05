import { StyleSheet, View } from 'react-native';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { font, space } from '@/constants/theme';
import { REQUEST_STATUS } from '@/features/attendance/corrections';
import { formatDay } from '@/lib/format';
import { formatDays } from './hr-helpers';
import { useLeaveRequests, usePersonLeave } from './use-hr';

/**
 * Another person's leave, for HR on their attendance screen: balances and their recent requests.
 * Hidden when the API says you may not see it (leave is a separate permission from attendance).
 */
export function PersonLeaveCard({ userId }: { userId: string }) {
  const leave = usePersonLeave(userId);
  const all = useLeaveRequests('all');
  const data = leave.data;
  if (!data || data.balances.length === 0) return null;
  const recent = (all.data ?? []).filter((r) => r.userId === userId).slice(0, 5);

  return (
    <Card style={{ gap: space[2] }}>
      <Text variant="section">Leave · {data.leaveYear.label}</Text>
      {data.balances.map((b) => (
        <View key={b.typeCode} style={styles.row}>
          <Text style={{ flex: 1 }}>{b.name}</Text>
          <Text style={styles.tabular}>
            {b.tracked ? `${b.available ?? b.balance} left` : b.paid ? 'no balance kept' : 'unpaid'}
            {b.usedThisYear > 0 ? ` · used ${formatDays(b.usedThisYear)}` : ''}
          </Text>
        </View>
      ))}
      {recent.length > 0 ? (
        <>
          <Text variant="label">Recent requests</Text>
          {recent.map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text variant="caption">
                  {r.typeName} · {formatDays(r.days)}
                </Text>
                <Text variant="caption" muted>
                  {r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} – ${formatDay(r.to)}`}
                </Text>
              </View>
              <Badge label={REQUEST_STATUS[r.status].label} t={REQUEST_STATUS[r.status].t} />
            </View>
          ))}
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  tabular: { fontFamily: font.medium, fontVariant: ['tabular-nums'] },
});
