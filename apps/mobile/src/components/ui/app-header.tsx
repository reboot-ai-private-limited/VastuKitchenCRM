import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, hit, space } from '@/constants/theme';
import { Text } from './text';

/**
 * One header for every pushed screen: status-bar inset + a 48 dp bar with a back arrow and a title.
 * Replaces the native header, which added a second top inset on edge-to-edge Android and left a large gap.
 */
type HeaderProps = {
  options: {
    title?: string;
    headerLeft?: (props: { canGoBack: boolean }) => React.ReactNode;
    headerRight?: (props: any) => React.ReactNode;
  };
  back?: unknown;
  navigation: { goBack: () => void };
};

export function AppHeaderBackButton({
  onPress,
  label = 'Go back',
}: {
  onPress: () => void;
  label?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={styles.back}
    >
      <Feather name="arrow-left" size={22} color={colors.primary} />
    </Pressable>
  );
}

export function AppHeader({ options, back, navigation }: HeaderProps) {
  const insets = useSafeAreaInsets();
  const title = typeof options.title === 'string' ? options.title : '';
  const left = options.headerLeft ? (
    options.headerLeft({ canGoBack: !!back })
  ) : back ? (
    <AppHeaderBackButton onPress={() => navigation.goBack()} />
  ) : (
    <View style={{ width: space[4] }} />
  );
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {left}
        {title ? (
          <Text
            variant="section"
            color={colors.inkDeep}
            numberOfLines={2}
            style={styles.title}
          >
            {title}
          </Text>
        ) : null}
        {options.headerRight ? options.headerRight({}) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.background },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingRight: space[4],
  },
  title: { flex: 1, lineHeight: 21 },
  back: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
});
