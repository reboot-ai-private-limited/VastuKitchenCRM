/** The project's money in one place: value, receipts and what extra requirements are charged. */
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { useOpsJob } from '@/features/projects/use-projects';
import { PaymentPanel } from '@/features/todos/payment-panel';
import { ValueHistory } from '@/features/todos/value-history';

export function PaymentsSegment({ projectId }: { projectId: string }) {
  const router = useRouter();
  const job = useOpsJob(projectId);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<PullRefresh onRefresh={() => job.refetch()} />}
    >
      <ValueHistory
        projectId={projectId}
        onOpenTodo={(id) => router.push({ pathname: '/todos/[id]', params: { id } } as Href)}
      />
      {job.data?.money ? (
        <View style={styles.card}>
          <Text variant="section" color={colors.inkDeep}>
            Payments
          </Text>
          <PaymentPanel projectId={projectId} money={job.data.money} totals={false} />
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
});
