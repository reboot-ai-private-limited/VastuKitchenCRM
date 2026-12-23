/** Delivering before the project reaches Dispatch: the warning, and the reason it needs. */
import { View } from 'react-native';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors, radius, space } from '@/constants/theme';

/** A reason the server will take. */
export const earlyOk = (reason: string): boolean => reason.trim().length >= 3;

export function EarlyWarning({ reason, onChange }: { reason: string; onChange: (v: string) => void }) {
  return (
    <View
      accessibilityRole="alert"
      style={{ gap: space[2], padding: space[3], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.destructive }}
    >
      <Text color={colors.inkDeep}>This project is not at Dispatch yet. Do you still want to deliver?</Text>
      <Text variant="caption" color={colors.inkMuted}>
        The delivery is marked “Sent early” and the Admin is told.
      </Text>
      <Input label="Why is it going early?" value={reason} onChangeText={onChange} maxLength={300} />
    </View>
  );
}
