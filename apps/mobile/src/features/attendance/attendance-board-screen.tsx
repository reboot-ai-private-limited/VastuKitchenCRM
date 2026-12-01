import { View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { colors, hit, space } from '@/constants/theme';
import { AttendanceBoardView } from './attendance-board-view';

export function AttendanceBoardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ headerShown: false }} />
      <View
        style={{
          paddingTop: insets.top + space[4],
          paddingHorizontal: space[4],
          paddingBottom: space[2],
        }}
      >
        <View style={{ justifyContent: 'center', alignItems: 'center', minHeight: 32 }}>
          {router.canGoBack() ? (
            <PressableScale
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={8}
              style={{ position: 'absolute', left: 0, minWidth: hit, minHeight: 32, justifyContent: 'center' }}
            >
              <Feather name="arrow-left" size={20} color={colors.inkDeep} />
            </PressableScale>
          ) : null}
          <Text variant="title" color={colors.inkDeep} style={{ textAlign: 'center' }}>
            Attendance board
          </Text>
        </View>
      </View>
      <AttendanceBoardView standalone />
    </View>
  );
}
