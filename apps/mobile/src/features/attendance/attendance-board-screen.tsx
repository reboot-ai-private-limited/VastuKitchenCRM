import { View } from 'react-native';
import { Stack, useCanGoBack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PageHeader } from '@/components/ui/page-header';
import { colors, space } from '@/constants/theme';
import { AttendanceBoardView } from './attendance-board-view';

export function AttendanceBoardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const canGoBack = useCanGoBack();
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
        <PageHeader
          title="Attendance board"
          subtitle="Who is in, late or away"
          onBack={canGoBack ? () => router.back() : undefined}
        />
      </View>
      <AttendanceBoardView standalone />
    </View>
  );
}
