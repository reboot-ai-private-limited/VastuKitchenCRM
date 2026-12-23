import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Text } from '@/components/ui/text';
import { colors, font, hit, radius, space } from '@/constants/theme';

/** A labelled text box in the plain form style (matches the phone and country fields). */
export function FormField({ label, ...rest }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="caption" muted>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.placeholder}
        style={styles.input}
        {...rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: hit,
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.lg,
    backgroundColor: colors.background,
    fontFamily: font.regular,
    fontSize: 16,
    color: colors.foreground,
  },
});
