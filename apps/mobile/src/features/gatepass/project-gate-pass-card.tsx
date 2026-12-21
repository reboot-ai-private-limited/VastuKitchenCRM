/** Inside the Dispatch step: whether a pass can be made, with a way into the project's gate pass. */
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';
import { useGateAccess, useProjectGatePass } from './use-gatepass';

export function ProjectGatePassCard({ projectId }: { projectId: string }) {
  const access = useGateAccess();
  const router = useRouter();
  const q = useProjectGatePass(projectId, access.view);
  // Not for people who do not handle passes (or an older server): nothing, not an error.
  if (!access.view || !q.data) return null;
  const gate = q.data;
  const made = gate.passes.filter((p) => p.status !== 'CANCELLED').length;
  return (
    <View style={styles.card}>
      <Text variant="section" color={colors.inkDeep}>
        Gate pass
      </Text>
      <Text muted>
        {gate.blocked ?? (made === 0 ? 'No gate pass yet.' : `${made} gate pass${made === 1 ? '' : 'es'} made.`)}
      </Text>
      <Button
        title={access.edit && gate.released ? 'Open and make a pass' : 'Open gate pass'}
        variant="outline"
        onPress={() => router.push(`/gate-pass/${projectId}` as Href)}
        fullWidth
      />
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
});
