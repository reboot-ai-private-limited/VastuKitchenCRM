import { useState } from 'react';
import { StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, hit } from '@/constants/theme';
import { PressableScale } from './pressable-scale';

type Props = Omit<TextInputProps, 'secureTextEntry'> & {
  containerStyle?: StyleProp<ViewStyle>;
};

/** A password field with an eye button to show or hide what was typed. Hidden by default. */
export function PasswordInput({ containerStyle, style, ...rest }: Props) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={[styles.wrap, containerStyle]}>
      <TextInput
        placeholderTextColor={colors.placeholder}
        // A visible password must not be capitalised or "corrected" by the keyboard.
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        secureTextEntry={!visible}
        style={[style, styles.input]}
      />
      <PressableScale
        onPress={() => setVisible((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        style={styles.toggle}
      >
        <Feather name={visible ? 'eye-off' : 'eye'} size={20} color={colors.mutedForeground} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center' },
  // Room on the right so the text never runs under the eye button.
  input: { flex: 1, paddingRight: hit },
  toggle: {
    position: 'absolute',
    right: 0,
    width: hit,
    height: hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
