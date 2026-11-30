import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { colors, radius } from '@/constants/theme';
import { PhotoViewer } from '@/features/projects/photo-viewer';
import { PressableScale } from './pressable-scale';

type Img = {
  publicId: string;
  url: string;
  thumbUrl: string;
  width?: number | null;
  height?: number | null;
};

function ratioOf(img: Img): number {
  if (!img.width || !img.height) return 4 / 3;
  return Math.min(2, Math.max(0.5, img.width / img.height));
}

/** Big proportional thumbnails (full-width for 1 photo, 2-column grid for multiple) that open in the zoomable photo viewer. */
export function PhotoGrid({ images, label = 'Photo' }: { images: Img[]; label?: string }) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  if (images.length === 0) return null;
  const shown = images.slice(0, 6);
  const single = shown.length === 1;
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {shown.map((img, i) => (
          <PressableScale
            key={img.publicId}
            onPress={() => setOpenAt(i)}
            accessibilityLabel={`${label} ${i + 1} of ${images.length}, open full size`}
            style={{
              width: single ? '100%' : '49%',
              aspectRatio: single ? ratioOf(img) : 1,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.cardBorder,
              overflow: 'hidden',
              backgroundColor: colors.muted,
            }}
          >
            <Image
              source={{ uri: single ? img.url : img.thumbUrl }}
              style={{ flex: 1 }}
              contentFit={single ? 'contain' : 'cover'}
              accessible={false}
            />
          </PressableScale>
        ))}
      </View>
      {openAt !== null ? (
        <PhotoViewer photos={images} startIndex={openAt} onClose={() => setOpenAt(null)} label={label} />
      ) : null}
    </>
  );
}
