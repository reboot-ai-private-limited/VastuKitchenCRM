import { useImperativeHandle, useMemo, useState, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const MIN_SCALE = 1;
export const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const STEP = 1.5;

export type ZoomHandle = { zoomIn: () => void; zoomOut: () => void; reset: () => void };

type Props = {
  uri: string;
  placeholderUri?: string;
  width: number;
  height: number;
  /** Space kept free above and below the unzoomed photo (for overlaid controls). */
  inset?: number;
  accessibilityLabel?: string;
  /** Called when a zoom settles, with the new scale (1 = fitted). */
  onZoomChange?: (scale: number) => void;
  /** True while two fingers are down, so a surrounding pager can stop scrolling. */
  onPinchActive?: (active: boolean) => void;
  ref?: Ref<ZoomHandle>;
};

function clamp(v: number, min: number, max: number) {
  'worklet';
  return Math.min(max, Math.max(min, v));
}

/** Photo with pinch, double-tap and drag-to-pan zoom. Needs a GestureHandlerRootView above it. */
export function ZoomableImage({ uri, placeholderUri, width, height, inset = 0, accessibilityLabel, onZoomChange, onPinchActive, ref }: Props) {
  const [zoomed, setZoomed] = useState(false);
  const boxHeight = height - inset * 2;
  // The photo's drawn size at scale 1; panning is limited to its edges, not the letterbox around it.
  const fitWidth = useSharedValue(width);
  const fitHeight = useSharedValue(boxHeight);
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lastFocalX = useSharedValue(0);
  const lastFocalY = useSharedValue(0);
  const lastPointers = useSharedValue(0);

  const settled = (next: number) => {
    setZoomed(next > MIN_SCALE);
    onZoomChange?.(next);
  };

  /** Animates to `next`, keeping the point (px, py), measured from the centre, under the finger. */
  const zoomTo = (next: number, px = 0, py = 0) => {
    'worklet';
    const s = clamp(next, MIN_SCALE, MAX_SCALE);
    const k = s / scale.get();
    const maxX = Math.max(0, (fitWidth.get() * s - width) / 2);
    const maxY = Math.max(0, (fitHeight.get() * s - height) / 2);
    x.set(withTiming(clamp(px - (px - x.get()) * k, -maxX, maxX)));
    y.set(withTiming(clamp(py - (py - y.get()) * k, -maxY, maxY)));
    scale.set(withTiming(s));
    scheduleOnRN(settled, s);
  };

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomTo(scale.get() * STEP),
    zoomOut: () => zoomTo(scale.get() / STEP),
    reset: () => zoomTo(MIN_SCALE),
  }));

  const pinch = Gesture.Pinch()
    .onTouchesDown((e) => {
      if (e.numberOfTouches > 1 && onPinchActive) scheduleOnRN(onPinchActive, true);
    })
    .onStart((e) => {
      lastFocalX.set(e.focalX - width / 2);
      lastFocalY.set(e.focalY - height / 2);
      lastPointers.set(e.numberOfPointers);
    })
    .onChange((e) => {
      const fx = e.focalX - width / 2;
      const fy = e.focalY - height / 2;
      // The focal point jumps when a finger is lifted or added; skip that frame.
      if (e.numberOfPointers > 1 && lastPointers.get() === e.numberOfPointers) {
        const s = clamp(scale.get() * e.scaleChange, MIN_SCALE, MAX_SCALE);
        const k = s / scale.get();
        const maxX = Math.max(0, (fitWidth.get() * s - width) / 2);
        const maxY = Math.max(0, (fitHeight.get() * s - height) / 2);
        x.set(clamp(fx - (lastFocalX.get() - x.get()) * k, -maxX, maxX));
        y.set(clamp(fy - (lastFocalY.get() - y.get()) * k, -maxY, maxY));
        scale.set(s);
      }
      lastFocalX.set(fx);
      lastFocalY.set(fy);
      lastPointers.set(e.numberOfPointers);
    })
    .onEnd(() => {
      // A nearly fitted photo snaps back so swiping between photos works again.
      if (scale.get() < 1.05) zoomTo(MIN_SCALE);
      else scheduleOnRN(settled, scale.get());
    })
    // Also runs when the pinch never activated (a tap or drag), so it must not touch the zoom.
    .onFinalize(() => {
      if (onPinchActive) scheduleOnRN(onPinchActive, false);
    });

  // Off at scale 1 so horizontal swipes reach the pager.
  const pan = Gesture.Pan()
    .enabled(zoomed)
    .maxPointers(1)
    .onChange((e) => {
      const maxX = Math.max(0, (fitWidth.get() * scale.get() - width) / 2);
      const maxY = Math.max(0, (fitHeight.get() * scale.get() - height) / 2);
      x.set(clamp(x.get() + e.changeX, -maxX, maxX));
      y.set(clamp(y.get() + e.changeY, -maxY, maxY));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e, success) => {
      if (!success) return;
      if (scale.get() > MIN_SCALE) zoomTo(MIN_SCALE);
      else zoomTo(DOUBLE_TAP_SCALE, e.x - width / 2, e.y - height / 2);
    });

  const gesture = Gesture.Simultaneous(pinch, pan, doubleTap);

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  const box = useMemo(() => ({ width, height: boxHeight }), [width, boxHeight]);

  return (
    <GestureDetector gesture={gesture}>
      {/* Gestures are measured on this untransformed view so focal points stay stable. */}
      <View style={[styles.page, { width, height }]} collapsable={false}>
        <Animated.View style={animated}>
          <Image
            source={{ uri }}
            placeholder={placeholderUri ? { uri: placeholderUri } : undefined}
            style={box}
            contentFit="contain"
            // Decode at full size so detail stays sharp when zoomed.
            allowDownscaling={false}
            onLoad={(e) => {
              const { width: w, height: h } = e.source;
              if (!w || !h) return;
              const fit = Math.min(box.width / w, box.height / h);
              fitWidth.set(w * fit);
              fitHeight.set(h * fit);
            }}
            accessibilityLabel={accessibilityLabel}
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
