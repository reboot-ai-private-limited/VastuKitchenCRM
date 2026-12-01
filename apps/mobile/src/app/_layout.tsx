import { useEffect } from 'react';
import { Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_600SemiBold,
  Roboto_700Bold,
  useFonts,
} from '@expo-google-fonts/roboto';
import { QueryClientProvider } from '@tanstack/react-query';
import { getMe } from '@/lib/api/endpoints/auth';
import { session, useSession } from '@/lib/auth/session';
import { UpdateBanner, useAppConfigBootstrap, useAppGate } from '@/lib/app-config';
import { queryClient } from '@/lib/query/client';
import { useOutboxRunner } from '@/offline';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { status } = useSession();
  useOutboxRunner();
  useAppConfigBootstrap();
  // A forced update or maintenance mode replaces every other screen (never set while offline).
  const blocked = useAppGate() !== null;
  const [fontsLoaded, fontError] = useFonts({
    Roboto_400Regular,
    Roboto_500Medium,
    Roboto_600SemiBold,
    Roboto_700Bold,
  });

  useEffect(() => {
    void session.restore();
  }, []);

  useEffect(() => {
    if (status === 'signedOut') {
      queryClient.clear();
      return;
    }
    if (status === 'signedIn') {
      const ctrl = new AbortController();
      getMe(ctrl.signal)
        .then((me) => session.updateUser(me))
        .catch(() => undefined);
      return () => ctrl.abort();
    }
  }, [status]);

  const ready = status !== 'booting' && (fontsLoaded || !!fontError);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) {
    return (
      <LinearGradient
        colors={['#B1E8D9', '#EEF9F5', '#69CABB']}
        locations={[0, 0.48, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        onLayout={() => void SplashScreen.hideAsync()}
      >
        <StatusBar style="dark" />
        <Image
          source={require('../../assets/splash-logo.png')}
          style={{ width: 192, height: 192 }}
          resizeMode="contain"
          accessible
          accessibilityLabel="Vastu Kitchen"
        />
      </LinearGradient>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* Without this the provider keeps the whole app below the status bar, so no header can reach the notch. */}
        <KeyboardProvider statusBarTranslucent>
          <QueryClientProvider client={queryClient}>
            <StatusBar style="dark" />
            <UpdateBanner />
            <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
              <Stack.Protected guard={blocked}>
                <Stack.Screen name="app-update" />
              </Stack.Protected>
              <Stack.Protected guard={!blocked && status === 'signedOut'}>
                <Stack.Screen name="(auth)" />
              </Stack.Protected>
              {/* Reachable when signed in too, so the screen can offer to sign out first. */}
              <Stack.Protected guard={!blocked}>
                <Stack.Screen name="invite/[token]" />
              </Stack.Protected>
              <Stack.Protected guard={!blocked && status === 'signedIn'}>
                <Stack.Screen name="(app)" />
              </Stack.Protected>
            </Stack>
          </QueryClientProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
