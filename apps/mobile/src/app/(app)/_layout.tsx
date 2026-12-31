import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { Button, Linking, Text, View } from 'react-native';
import { roleSchema } from '@vastu/contracts';
import { APP_VERSION } from '@/lib/app-config/installed-version';
import { useAppConfigState } from '@/lib/app-config/store';
import { queryClient } from '@/lib/query/client';
import { AppHeader } from '@/components/ui/app-header';
import { session, useSession } from '@/lib/auth/session';
import { PushBoot } from '@/lib/push/use-push';

// Keep a failed signed-in render recoverable without erasing sign-in or offline edits.
export function ErrorBoundary({ retry, error }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text>We couldn’t open this screen. Try loading fresh data.</Text>
      <Text selectable>
        {APP_VERSION} · {error.name}
      </Text>
      <Button
        title="Reload data"
        onPress={() => {
          queryClient.removeQueries({ type: 'inactive' });
          void retry();
        }}
      />
      <Button title="Sign out" onPress={() => void session.clear()} />
    </View>
  );
}

export default function AppLayout() {
  const { user } = useSession();
  const { config } = useAppConfigState();
  if (!user) return null;
  // Both cached sessions and new sign-ins can carry a role added after this APK shipped.
  if (!roleSchema.safeParse(user.role).success) {
    const url = config?.storeUrl ?? config?.apkUrl;
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
        <Text>
          This version ({APP_VERSION}) doesn’t support your role. Please update the app or contact
          your administrator.
        </Text>
        {url && <Button title="Update app" onPress={() => void Linking.openURL(url)} />}
        <Button title="Sign out" onPress={() => void session.clear()} />
      </View>
    );
  }
  const isCustomer = user.role === 'CUSTOMER';

  return (
    <>
      <PushBoot />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          animationDuration: 250,
          header: (props) => <AppHeader {...props} />,
        }}
      >
        {/* Staff-only pushed screens live in this guard so a customer cannot open them by deep link. */}
        <Stack.Protected guard={!isCustomer}>
          <Stack.Screen name="(staff)" />
          <Stack.Screen name="proposals/index" />
          <Stack.Screen name="proposals/[id]" />
          <Stack.Screen name="proposals/new" />
          <Stack.Screen name="proposals/brochure" />
          <Stack.Screen name="proposals/edit/[id]" />
          <Stack.Screen name="customers/[id]" />
          <Stack.Screen name="leads/new" />
          <Stack.Screen name="leads/[id]" />
          <Stack.Screen name="leads/documents/[id]" />
          <Stack.Screen name="attendance/index" />
          <Stack.Screen name="attendance/board" />
          <Stack.Screen name="attendance/[userId]" />
          <Stack.Screen name="hr/leave" />
          <Stack.Screen name="hr/approvals" />
          <Stack.Screen name="hr/expenses" />
          <Stack.Screen name="hr/payslips/index" />
          <Stack.Screen name="hr/payslips/[id]" />
          <Stack.Screen name="todos/[id]" />
          <Stack.Screen name="projects/[id]" />
          <Stack.Screen name="stock/index" />
          <Stack.Screen name="stock/[id]" />
          <Stack.Screen name="whatsapp/index" />
          <Stack.Screen name="whatsapp/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={isCustomer}>
          <Stack.Screen name="(customer)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
