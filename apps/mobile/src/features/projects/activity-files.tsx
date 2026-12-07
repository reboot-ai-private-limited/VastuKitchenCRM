import { useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ProjectActivityDto } from '@vastu/contracts';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, radius, space, tone } from '@/constants/theme';
import { PhotoViewer } from './photo-viewer';

type ActivityFile = NonNullable<ProjectActivityDto['files']>[number];

/**
 * The files a to-do line points at: photos as small thumbnails (tap → full screen), other files by
 * name (tap → open). The links are short-lived, so images are never cached to disk.
 */
export function ActivityFiles({ files }: { files: ActivityFile[] }) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  const shown = files.slice(0, 12);
  const photos = shown.filter((f) => f.image && f.thumbUrl);
  const others = shown.filter((f) => !(f.image && f.thumbUrl));
  if (shown.length === 0) return null;
  const viewer = photos.map((f) => ({ publicId: f.url, url: f.url, thumbUrl: f.thumbUrl! }));
  return (
    <View style={styles.wrap}>
      {photos.length > 0 ? (
        <View style={styles.row}>
          {photos.map((f, i) => (
            <PressableScale
              key={f.url}
              onPress={() => setOpenAt(i)}
              accessibilityLabel={`${f.fileName}, open full size`}
              style={styles.thumb}
            >
              <Image
                source={{ uri: f.thumbUrl! }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory"
              />
            </PressableScale>
          ))}
        </View>
      ) : null}
      {others.map((f) => (
        <PressableScale
          key={f.url}
          onPress={() => void Linking.openURL(f.url).catch(() => Alert.alert('Could not open the file'))}
          accessibilityLabel={`Open ${f.fileName}`}
          style={styles.chip}
        >
          <Feather name="file-text" size={14} color={tone.accent.fg} />
          <Text variant="caption" color={colors.inkDeep} numberOfLines={1} style={{ flexShrink: 1 }}>
            {f.fileName}
          </Text>
        </PressableScale>
      ))}
      {openAt !== null ? (
        <PhotoViewer photos={viewer} startIndex={openAt} onClose={() => setOpenAt(null)} label="To-do photo" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2], marginTop: space[1] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    overflow: 'hidden',
    backgroundColor: colors.muted,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
});
