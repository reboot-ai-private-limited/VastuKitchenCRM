/** Requirements raised the old way still need resolving. */
import { Alert, StyleSheet, View } from 'react-native';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors, font, radius, space } from '@/constants/theme';
import { useOpsJob, useResolveOpsRequirement } from '@/features/projects/use-projects';
import { ApiError } from '@/lib/api/client';

export function OldRequirements({ projectId, closed }: { projectId: string; closed: boolean }) {
  const q = useOpsJob(projectId);
  const resolve = useResolveOpsRequirement(projectId);
  // No production record yet (404) is normal: there is nothing to show.
  const job = q.data;
  if (!job) return null;

  return (
    <View style={{ gap: space[3] }}>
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
  title: { flex: 1, fontFamily: font.semibold },
  requirement: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});
