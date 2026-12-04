import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { colors, tone } from '@/constants/theme';
import type { AssistantQuickPromptDto } from '@vastu/contracts';

const icons: Record<string, keyof typeof Feather.glyphMap> = {
  dashboard: 'bell', whatsapp: 'message-circle', leads: 'trending-up',
  complaints: 'clipboard', stocks: 'package', attendance: 'calendar',
};
const iconColors: Record<string, string> = {
  dashboard: tone.warning.fg, whatsapp: colors.primary, leads: tone.info.fg,
  complaints: tone.neutral.fg, stocks: tone.warning.fg, attendance: tone.danger.fg,
};

function Satellite({ index, count, section }: { index: number; count: number; section?: string }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withRepeat(withTiming(2 * Math.PI, { duration: 30000, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1);
    return () => { progress.value = 0; };
  }, [progress]);
  const animated = useAnimatedStyle(() => {
    const angle = progress.value + (index * 2 * Math.PI) / count - 35 * Math.PI / 180;
    const x = Math.cos(angle) * 100;
    const y = Math.sin(angle) * 42;
    const depth = Math.sin(angle) * 90;
    const perspective = 700 / (700 - depth);
    const tilt = -15 * Math.PI / 180;
    return {
      zIndex: depth > 1 ? 2 : 0,
      opacity: 0.8 + 0.2 * (depth + 90) / 180,
      transform: [
        { translateX: (x * Math.cos(tilt) - y * Math.sin(tilt)) * perspective },
        { translateY: (x * Math.sin(tilt) + y * Math.cos(tilt)) * perspective },
        { scale: perspective },
      ],
    };
  });
  return <Animated.View style={[styles.satellite, animated]}><Feather name={icons[section ?? ''] ?? 'clipboard'} size={26} color={iconColors[section ?? ''] ?? colors.primary} /></Animated.View>;
}

export function AgentOrbit({ prompts }: { prompts: AssistantQuickPromptDto[] }) {
  const float = useSharedValue(0);
  useEffect(() => {
    float.value = withRepeat(withTiming(-8, { duration: 2400, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }), -1, true);
    return () => { float.value = 0; };
  }, [float]);
  const floatingStyle = useAnimatedStyle(() => ({ transform: [{ translateY: float.value }] }));
  return (
    <View style={styles.scene} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.glow} />
      <Animated.View style={[styles.mascotLayer, floatingStyle]}><Image source={require('../../../assets/vaastu-agent-mascot.png')} style={styles.mascot} resizeMode="contain" /></Animated.View>
      {prompts.map((prompt, index) => <Satellite key={prompt.id} index={index} count={prompts.length} section={prompt.section} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { width: 260, height: 220, alignItems: 'center', justifyContent: 'center' },
  mascot: { width: 104, height: 104 },
  mascotLayer: { zIndex: 1 },
  glow: { position: 'absolute', width: 116, height: 116, borderRadius: 58, backgroundColor: colors.primarySoft, opacity: 0.55 },
  satellite: { position: 'absolute' },
});
