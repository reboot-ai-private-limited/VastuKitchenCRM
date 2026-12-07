/**
 * Payments and old-style requirements of a project. They used to live on the Production tab, and
 * stay reachable here even on a project that has no payment to-do.
 */
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';
import { useOpsJob, useResolveOpsRequirement } from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';
import { formatINR } from '@/lib/format';
import { PaymentPanel } from './payment-panel';

export function ProjectMoney({ projectId, closed }: { projectId: string; closed: boolean }) {
  const q = useOpsJob(projectId);
  const resolve = useResolveOpsRequirement(projectId);
  const [open, setOpen] = useState(false);
  // No production record yet (404) is normal: there is nothing to show.
  const job = q.data;
  if (!job) return null;
  const money = job.money;

  return (
    <View style={{ gap: space[3] }}>
      {money ? (
        <View style={styles.card}>
          <PressableScale
            onPress={() => setOpen((v) => !v)}
            accessibilityState={{ expanded: open }}
            accessibilityLabel="Payments"
            style={styles.header}
          >
            <Text variant="label" color={colors.inkDeep} style={styles.title}>
              Payments
            </Text>
            <Text variant="caption" color={colors.inkMuted}>
              {money.balance === null ? 'Order value not set' : `Due ${formatINR(money.balance)}`}
            </Text>
            <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
          </PressableScale>
          {open ? <PaymentPanel projectId={projectId} money={money} /> : null}
        </View>
      ) : null}

      {job.requirements.length > 0 ? (
        <View style={styles.card}>
          <Text variant="label" color={colors.inkDeep} style={styles.title}>
            Requirements raised earlier
          </Text>
          {job.requirements.map((r) => (
            <View key={r.id} style={styles.requirement}>
              <View style={{ flex: 1, gap: 4 }}>
                <Badge
                  label={r.status === 'OPEN' ? 'Open' : 'Resolved'}
                  t={r.status === 'OPEN' ? 'warning' : 'success'}
                />
                <Text color={colors.inkDeep}>{r.text || 'Media attachment'}</Text>
                {r.resolution ? (
                  <Text variant="caption" muted>
                    {r.resolution}
                  </Text>
                ) : null}
              </View>
              {r.status === 'OPEN' && !closed ? (
                <Button
                  title="Resolve"
                  variant="outline"
                  size="sm"
                  disabled={resolve.isPending}
                  onPress={() =>
                    resolve.mutate(
                      { id: r.id },
                      {
                        onError: (e) =>
                          Alert.alert(
                            'Could not resolve',
                            e instanceof ApiError ? e.message : 'Check your connection.',
                          ),
                      },
                    )
                  }
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: space[3],
    gap: space[2],
  },
  header: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { flex: 1, fontFamily: font.semibold },
  requirement: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
