import { gateKey } from '@vastu/contracts';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PullRefresh } from '@/components/ui/pull-refresh';
import { QueryLoading, hasReadError } from '@/components/ui/query-feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { formatQty } from '@/features/stock/stock-helpers';
import { GatePassCard } from './gate-pass-card';
import { NewPassSheet } from './new-pass-sheet';
import { useGateAccess, useProjectGatePass } from './use-gatepass';

/** What is left to send for one project, the passes made, and a new one. */
export function ProjectGatePassScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const access = useGateAccess();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const q = useProjectGatePass(projectId, access.view);
  const [making, setMaking] = useState(false);
  const back = router.canGoBack() ? () => router.back() : undefined;
  const gate = q.data;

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
        <PageHeader title="Gate pass" subtitle={gate?.projectName} onBack={back} />
        {!access.view && !access.loading ? (
          <EmptyState icon="lock" message="Only the Factory team lead, Dispatch or an Admin can open gate passes." />
        ) : q.isPending ? (
          <QueryLoading query={q}>
            <Skeleton height={120} />
          </QueryLoading>
        ) : hasReadError(q) || !gate ? (
          <View style={{ alignItems: 'center', gap: space[3] }}>
            <Text muted style={{ textAlign: 'center' }}>
              {q.error?.message ?? 'Could not load.'}
            </Text>
            <Button title="Retry" variant="outline" onPress={() => void q.refetch()} />
          </View>
        ) : (
          <>
            {gate.blocked ? <Text muted>{gate.blocked}</Text> : null}
            {access.edit && gate.released ? (
              <Button title="Make gate pass" onPress={() => setMaking(true)} fullWidth />
            ) : null}

            {gate.lines.length > 0 ? (
              <View style={styles.card}>
                <View style={styles.line}>
                  <Text variant="label" color={colors.inkDeep} style={{ flex: 1 }}>
                    Product
                  </Text>
                  <Text variant="label" color={colors.inkDeep} style={styles.num}>
                    Sent
                  </Text>
                  <Text variant="label" color={colors.inkDeep} style={styles.num}>
                    Left
                  </Text>
                </View>
                {gate.lines.map((l) => (
                  <View key={gateKey(l)} style={styles.line}>
                    <View style={{ flex: 1 }}>
                      <Text color={colors.inkDeep} numberOfLines={2}>
                        {l.label}
                      </Text>
                      <Text variant="caption" color={colors.inkMuted}>
                        of {formatQty(l.total)} {l.unit ?? ''}
                        {l.waiting > 0 ? ` · ${formatQty(l.waiting)} waiting` : ''}
                      </Text>
                    </View>
                    <Text style={styles.num} color={colors.inkDeep}>
                      {formatQty(l.sent)}
                    </Text>
                    <Text style={[styles.num, { fontFamily: font.semibold }]} color={colors.inkDeep}>
                      {formatQty(l.left)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {gate.passes.map((p) => (
              <GatePassCard key={p.id} pass={p} canEdit={access.edit} />
            ))}
            {gate.passes.length === 0 && gate.released ? <Text muted>No gate pass yet.</Text> : null}
          </>
        )}
      </ScrollView>
      {making && gate ? <NewPassSheet gate={gate} onClose={() => setMaking(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  card: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.card,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  num: { width: 52, textAlign: 'right' },
});
