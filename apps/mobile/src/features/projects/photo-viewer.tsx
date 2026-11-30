import { useRef, useState } from 'react';
import { FlatList, Modal, Platform, Share, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { MAX_SCALE, ZoomableImage, type ZoomHandle } from '@/components/ui/zoomable-image';
import { colors, hit, radius, space } from '@/constants/theme';

export type ViewerPhoto = { publicId: string; url: string; thumbUrl: string };

type Props = { photos: ViewerPhoto[]; startIndex: number; onClose: () => void; label?: string };

/** Full-screen photo pager: swipe between photos, zoom (pinch, double-tap or buttons), share, close. */
export function PhotoViewer(props: Props) {
  // A Modal is its own window, so it needs its own safe-area provider or the insets read as 0.
  return (
    <Modal
      visible={props.photos.length > 0}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* Android renders a Modal outside the app's gesture root, so it needs its own. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <ViewerBody {...props} />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

function ViewerBody({ photos, startIndex, onClose, label = 'Photo' }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  const [scale, setScale] = useState(1);
  const [pinching, setPinching] = useState(false);
  const zoomRef = useRef<ZoomHandle>(null);
  const visible = photos.length > 0;

  const share = () => {
    const url = photos[index]?.url;
    if (!url) return;
    void Share.share(Platform.OS === 'ios' ? { url } : { message: url }).catch(() => undefined);
  };

  return (
    <>
      <View style={styles.backdrop} accessibilityViewIsModal>
        {visible ? (
          <FlatList
            data={photos}
            horizontal
            pagingEnabled
            scrollEnabled={scale === 1 && !pinching}
            keyExtractor={(p) => p.publicId}
            initialScrollIndex={Math.min(startIndex, photos.length - 1)}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            extraData={index}
            renderItem={({ item, index: i }) => (
              <ZoomableImage
                ref={i === index ? zoomRef : undefined}
                uri={item.url}
                placeholderUri={item.thumbUrl}
                width={width}
                height={height}
                inset={Math.max(insets.top, insets.bottom) + hit + space[3]}
                onZoomChange={setScale}
                onPinchActive={setPinching}
                accessibilityLabel={label}
              />
            )}
          />
        ) : null}
        <View style={[styles.bar, { top: insets.top + space[2] }]}>
          <Text variant="caption" color={colors.primaryForeground}>
            {photos.length > 1 ? `${index + 1} / ${photos.length}` : ''}
          </Text>
          <View style={{ flex: 1 }} />
          <PressableScale onPress={share} accessibilityLabel="Share photo" style={styles.btn}>
            <Feather name="share-2" size={20} color={colors.primaryForeground} />
          </PressableScale>
          <PressableScale onPress={onClose} accessibilityLabel="Close photo" style={styles.btn}>
            <Feather name="x" size={24} color={colors.primaryForeground} />
          </PressableScale>
        </View>
        <View style={[styles.zoomBar, { bottom: insets.bottom + space[2] }]}>
          <PressableScale
            onPress={() => zoomRef.current?.zoomOut()}
            disabled={scale <= 1}
            accessibilityLabel="Zoom out"
            style={[styles.btn, scale <= 1 && styles.btnOff]}
          >
            <Feather name="zoom-out" size={20} color={colors.primaryForeground} />
          </PressableScale>
          <PressableScale onPress={() => zoomRef.current?.reset()} accessibilityLabel="Reset zoom" style={styles.level}>
            <Text variant="label" color={colors.primaryForeground}>
              {Math.round(scale * 100)}%
            </Text>
          </PressableScale>
          <PressableScale
            onPress={() => zoomRef.current?.zoomIn()}
            disabled={scale >= MAX_SCALE}
            accessibilityLabel="Zoom in"
            style={[styles.btn, scale >= MAX_SCALE && styles.btnOff]}
          >
            <Feather name="zoom-in" size={20} color={colors.primaryForeground} />
          </PressableScale>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000' },
  bar: { position: 'absolute', left: space[3], right: space[3], flexDirection: 'row', alignItems: 'center', gap: space[2] },
  btn: {
    width: hit,
    height: hit,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  btnOff: { opacity: 0.4 },
  zoomBar: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[2] },
  level: {
    minWidth: 72,
    height: hit,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
});
