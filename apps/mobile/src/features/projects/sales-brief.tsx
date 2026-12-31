import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import type { ProjectDto } from '@vastu/contracts';
import { Text } from '@/components/ui/text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, space, radius } from '@/constants/theme';
import { formatDay } from '@/lib/format';
import { ActivityFiles } from './activity-files';
import { useProjectTodos } from './use-projects';

export function SalesBrief({ project, task = false }: { project: ProjectDto; task?: boolean }) {
  const b = project.salesBrief;
  if (
    project.myAccess === 'CUSTOMER' ||
    project.myAccess === 'SUMMARY' ||
    (!b && !(task && project.siteAddress))
  )
    return null;
  return (
    <View style={styles.section}>
      <Text variant="label" color={colors.inkDeep}>
        Sales brief
      </Text>
      {task ? (
        <Text>
          {project.customer.name} · {project.customer.phone}
        </Text>
      ) : null}
      {task && project.siteAddress ? <Text>{project.siteAddress}</Text> : null}
      {b?.deliveryDate ? <Text>Target delivery · {formatDay(b.deliveryDate)}</Text> : null}
      {b?.requirements ? (
        <View>
          <Text variant="caption" muted>
            Customer requirements
          </Text>
          <Text>{b.requirements}</Text>
        </View>
      ) : null}
      {b?.commitments ? (
        <View>
          <Text variant="caption" muted>
            Sales commitments
          </Text>
          <Text>{b.commitments}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function EarlierWork({ projectId, ids }: { projectId: string; ids: string[] }) {
  const router = useRouter();
  const { data } = useProjectTodos(projectId, 'all');
  const done = data?.filter((t) => ids.includes(t.id) && t.completed && !t.system?.skippedReason);
  if (!done?.length) return null;
  return (
    <View style={styles.section}>
      <Text variant="label" color={colors.inkDeep}>
        Previous work
      </Text>
      {done.map((t) => {
        const final = t.measurements?.find((m) => m.final);
        const files = [
          ...[...t.files, ...(final?.files ?? [])].map((f) => ({
            fileName: f.fileName,
            url: f.url,
            image: f.resourceType === 'image',
            thumbUrl: f.resourceType === 'image' ? f.url : null,
          })),
          ...t.images.map((i, n) => ({
            fileName: 'Photo ' + (n + 1),
            url: i.url,
            image: true,
            thumbUrl: i.thumbUrl,
          })),
        ];
        return (
          <View key={t.id}>
            <PressableScale
              accessibilityRole="link"
              accessibilityLabel={'Open ' + t.title}
              style={{ paddingVertical: space[2] }}
              onPress={() => router.push({ pathname: '/todos/[id]', params: { id: t.id } } as Href)}
            >
              <Text variant="label" color={colors.tealStrong}>
                {t.title} →
              </Text>
            </PressableScale>
            {final ? (
              <Text>
                Final measurement · {final.title} {final.note}
              </Text>
            ) : null}
            {files.length ? <ActivityFiles files={files} /> : null}
          </View>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  section: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
});
