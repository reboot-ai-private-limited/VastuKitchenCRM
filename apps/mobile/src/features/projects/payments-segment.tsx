/** The project's money in one place: value, receipts and what extra requirements are charged. */
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { useOpsJob, useProjectTodos } from '@/features/projects/use-projects';
import { PaymentPanel } from '@/features/todos/payment-panel';
import { ValueHistory } from '@/features/todos/value-history';
import { formatINR } from '@/lib/format';

export function PaymentsSegment({ projectId }: { projectId: string }) {
  const router = useRouter();
  const job = useOpsJob(projectId);
  const todos = useProjectTodos(projectId, 'all', false);
  const charged = (todos.data ?? []).filter((t) => t.charge !== null);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<PullRefresh onRefresh={() => Promise.all([job.refetch(), todos.refetch()])} />}
    >
      <ValueHistory projectId={projectId} />
      {job.data?.money ? (
        <View style={styles.card}>
          <Text variant="section" color={colors.inkDeep}>
            Payments
          </Text>
          <PaymentPanel projectId={projectId} money={job.data.money} totals={false} />
        </View>
      ) : null}
      {charged.length > 0 ? (
        <View style={styles.card}>
          <Text variant="section" color={colors.inkDeep}>
            Extra charges
          </Text>
          {charged.map((t) => (
            <PressableScale
              key={t.id}
              onPress={() => router.push({ pathname: '/todos/[id]', params: { id: t.id } } as Href)}
              accessibilityLabel={`Open ${t.title}`}
              style={styles.row}
            >
              <Text color={colors.inkDeep} numberOfLines={2} style={{ flex: 1 }}>
                {t.title}
              </Text>
              <Text variant="label" color={colors.inkDeep} style={styles.figure}>
                {formatINR(t.charge ?? 0)}
              </Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageSoft },
  content: { padding: space[4], gap: space[4] },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: space[3],
    gap: space[2],
  },
  row: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  figure: { fontFamily: font.semibold, fontVariant: ['tabular-nums'] },
});
