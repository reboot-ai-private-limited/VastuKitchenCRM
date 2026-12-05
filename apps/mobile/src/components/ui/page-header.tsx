import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, hit } from '@/constants/theme';
import { PressableScale } from './pressable-scale';
import { Text } from './text';

type Props = {
  title: string;
  /** Small line under the title (a count, a date, what the screen is for). */
  subtitle?: string;
  /** Shows a back arrow before the title. */
  onBack?: () => void;
  /** Actions at the right end of the row. */
  right?: ReactNode;
};

/** Screen title on the left with a small subtitle under it, the same look as the home screens. */
export function PageHeader({ title, subtitle, onBack, right }: Props) {
  return (
    <View style={styles.row}>
      {onBack ? (
        <PressableScale
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          style={styles.back}
        >
          <Feather name="arrow-left" size={20} color={colors.inkDeep} />
        </PressableScale>
      ) : null}
      <View style={styles.text}>
        <Text variant="title" color={colors.inkDeep} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" muted numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  back: { minWidth: 32, minHeight: hit, justifyContent: 'center', marginLeft: -4 },
  text: { flex: 1, gap: 2 },
  subtitle: { fontVariant: ['tabular-nums'] },
});
