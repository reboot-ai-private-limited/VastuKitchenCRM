import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { LEAD_FILE_SOURCES, type LeadFileDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, space } from '@/constants/theme';
import { formatBytes } from '@/lib/format';
import { useAddFromLead } from './use-projects';

const SOURCE: Record<LeadFileDto['source'], string> = {
  DOCUMENT: 'Lead documents',
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
};
/** The most one call links in. */
const MAX_PICK = 50;

/** Pick files from the project's lead. They are linked, not copied, and start as team only. */
export function AddFromLeadSheet({
  projectId,
  files,
  folderId,
  onClose,
}: {
  projectId: string;
  files: LeadFileDto[];
  folderId: string | null;
  onClose: () => void;
}) {
  const add = useAddFromLead(projectId);
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) =>
    setPicked((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < MAX_PICK ? [...cur, id] : cur,
    );

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="Add from lead"
      subtitle="Linked, not copied. Team only until you share it."
      footer={
        <Button
          title={picked.length ? `Add ${picked.length}` : 'Choose files'}
          onPress={() =>
            add.mutate(
              { publicIds: picked, ...(folderId ? { folderId } : {}) },
              { onSuccess: onClose },
            )
          }
          disabled={picked.length === 0}
          loading={add.isPending}
          fullWidth
        />
      }
    >
      {LEAD_FILE_SOURCES.map((source) => {
        const group = files.filter((f) => f.source === source);
        if (group.length === 0) return null;
        return (
          <View key={source}>
            <Text variant="caption" muted>
              {SOURCE[source]}
            </Text>
            {group.map((f) => {
              const on = f.added || picked.includes(f.publicId);
              return (
                <PressableScale
                  key={f.publicId}
                  onPress={() => toggle(f.publicId)}
                  disabled={f.added}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: f.added }}
                  accessibilityLabel={f.name}
                  style={styles.row}
                >
                  <Feather
                    name={on ? 'check-square' : 'square'}
                    size={20}
                    color={f.added ? colors.inkMuted : colors.tealStrong}
                  />
                  <Text numberOfLines={1} style={{ flex: 1 }}>
                    {f.name}
                  </Text>
                  <Text variant="caption" muted>
                    {f.added ? 'Already added' : f.bytes != null ? formatBytes(f.bytes) : ''}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        );
      })}
      {add.error ? (
        <Text variant="caption" color={colors.destructive}>
          {add.error.message}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: hit },
});
