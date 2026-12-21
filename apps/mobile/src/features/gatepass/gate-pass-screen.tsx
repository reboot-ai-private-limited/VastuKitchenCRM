import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GATE_PASS_STATUS_LABEL, GATE_PASS_STATUSES, type GatePassStatus } from '@vastu/contracts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { GatePassCard } from './gate-pass-card';
import { useGateAccess, useGatePasses, useGateReady } from './use-gatepass';

const TABS = [...GATE_PASS_STATUSES, undefined] as const;

/** Projects ready to send goods, and every pass by status. */
export function GatePassScreen() {
  const access = useGateAccess();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<GatePassStatus | undefined>('ISSUED');
  const ready = useGateReady(access.view);
  const passes = useGatePasses(status, access.view);
  const open = (projectId: string) => router.push(`/gate-pass/${projectId}` as Href);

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
        refreshControl={
          <PullRefresh onRefresh={async () => void (await Promise.all([ready.refetch(), passes.refetch()]))} />
        }
      >
        <PageHeader
          title="Gate pass"
          subtitle="What is leaving the factory, and who is taking it"
          onBack={router.canGoBack() ? () => router.back() : undefined}
        />
        {!access.view ? (
          access.loading ? (
            <Skeleton height={72} />
          ) : (
            <EmptyState icon="lock" message="Only the Factory team lead, Dispatch or an Admin can open gate passes." />
          )
        ) : (
          <>
            {ready.data && ready.data.length > 0 ? (
              <View style={{ gap: space[2] }}>
                <Text variant="label" color={colors.inkDeep}>
                  Ready to send goods
                </Text>
                {ready.data.map((p) => (
                  <PressableScale
                    key={p.projectId}
                    onPress={() => open(p.projectId)}
                    accessibilityLabel={`Open gate pass for ${p.projectName}`}
                    style={styles.ready}
                  >
                    <Text color={colors.inkDeep}>{p.projectName}</Text>
                  </PressableScale>
                ))}
              </View>
            ) : null}

            <View style={styles.chips}>
              {TABS.map((t) => (
                <Chip
                  key={t ?? 'ALL'}
                  label={t ? GATE_PASS_STATUS_LABEL[t] : 'All'}
                  active={status === t}
                  onPress={() => setStatus(t)}
                />
              ))}
            </View>

            {passes.isPending ? (
              <QueryLoading query={passes}>
                <Skeleton height={140} />
              </QueryLoading>
            ) : hasReadError(passes) ? (
              <View style={{ alignItems: 'center', gap: space[3] }}>
                <Text muted style={{ textAlign: 'center' }}>
                  {passes.error?.message}
                </Text>
                <Button title="Retry" variant="outline" onPress={() => void passes.refetch()} />
              </View>
            ) : (passes.data ?? []).length === 0 ? (
              <EmptyState icon="check-circle" message="No gate passes here." />
            ) : (
              passes.data!.map((p) => (
                <PressableScale key={p.id} onPress={() => open(p.projectId)} accessibilityLabel={`${p.number}, open project`}>
                  <GatePassCard pass={p} canEdit={access.edit} />
                </PressableScale>
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  ready: {
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
});
