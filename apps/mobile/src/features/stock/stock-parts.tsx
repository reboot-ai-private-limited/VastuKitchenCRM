/** Small pieces shared by the stock list and the item screen. */
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { StockMovementType } from '@vastu/contracts';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { font, hit, radius, space, tone } from '@/constants/theme';
import { MOVEMENT_META } from './stock-helpers';

export const MOVEMENT_ICON: Record<StockMovementType, keyof typeof Feather.glyphMap> = {
  IN: 'arrow-down-circle',
  OUT: 'arrow-up-circle',
  ADJUST: 'refresh-cw',
};

const SHORT: Record<StockMovementType, string> = { IN: 'In', OUT: 'Out', ADJUST: 'Recount' };

/** The three things you can do to a balance, side by side. */
export function MovementButtons({
  itemName,
  onPress,
}: {
  itemName: string;
  onPress: (type: StockMovementType) => void;
}) {
  return (
    <View style={styles.row}>
      {(['IN', 'OUT', 'ADJUST'] as const).map((type) => {
        const t = tone[MOVEMENT_META[type].tone];
        return (
          <PressableScale
            key={type}
            onPress={() => onPress(type)}
            accessibilityLabel={`${MOVEMENT_META[type].label}, ${itemName}`}
            style={[styles.button, { backgroundColor: t.bg }]}
          >
            <Feather name={MOVEMENT_ICON[type]} size={16} color={t.fg} />
            <Text variant="caption" color={t.fg} style={styles.label}>
              {SHORT[type]}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[2] },
  button: {
    flex: 1,
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.lg,
  },
  label: { fontFamily: font.semibold },
});
