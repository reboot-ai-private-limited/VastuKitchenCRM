import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { PHONE_COUNTRIES } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ListRow } from '@/components/ui/list-row';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, radius, space } from '@/constants/theme';

export const countryName = (code: string) =>
  PHONE_COUNTRIES.find((c) => c.code === code)?.name ?? code;

/** The dial code a country's numbers start with. */
export const dialFor = (code: string) => PHONE_COUNTRIES.find((c) => c.code === code)?.dial;

export function CountryField({
  value,
  onChange,
}: {
  value: string;
  onChange: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="caption" muted>
        Country
      </Text>
      <PressableScale
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Country, ${countryName(value)}. Change`}
        style={styles.field}
      >
        <Text style={{ flex: 1 }}>{countryName(value)}</Text>
        <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
      </PressableScale>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Country">
        {PHONE_COUNTRIES.filter((c) => !c.archived || c.code === value).map((c) => (
          <ListRow
            key={c.code}
            title={c.name}
            showChevron={false}
            trailing={
              c.code === value ? <Feather name="check" size={18} color={colors.primary} /> : null
            }
            onPress={() => {
              onChange(c.code);
              setOpen(false);
            }}
          />
        ))}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    minHeight: hit,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.lg,
    backgroundColor: colors.background,
  },
});
