import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import { ApiError, RequestTimeoutError } from '@/lib/api/client';

if (Platform.OS !== 'web') {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener('change', (state) => {
      handleFocus(state === 'active');
    });
    return () => sub.remove();
  });

  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((s) => {
      // Rely on link connectivity (`isConnected`): NetInfo's third-party `isInternetReachable` ping
      // frequently reports false on cellular/Wi-Fi and stalls all TanStack Query fetches.
      setOnline(s.isConnected !== false);
    }),
  );
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Kept long enough for the saved copy (see persist.ts) to still have the data at next launch.
      gcTime: 24 * 60 * 60_000,
      refetchOnReconnect: true,
      // A deadline already used the full wait budget. Leave the next attempt to the user.
      retry: (count, err) =>
        count < 1 && !(err instanceof RequestTimeoutError) && !(err instanceof ApiError && err.status < 500),
      retryDelay: 1_000,
    },
  },
});
