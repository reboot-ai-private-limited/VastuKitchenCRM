import type { ReactNode } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/lib/api/client';
import { space } from '@/constants/theme';
import { Button } from './button';
import { Text } from './text';

type ReadState = {
  data: unknown;
  error: unknown;
  isError: boolean;
  isPlaceholderData?: boolean;
  isFetchNextPageError?: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
};

export function hasReadError(query: ReadState): boolean {
  const unavailable = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  return query.isError && (query.data === undefined || query.isPlaceholderData === true || unavailable);
}

export function QueryLoading({ query, children }: { query: Pick<ReadState, 'fetchStatus'>; children: ReactNode }) {
  return query.fetchStatus === 'paused' ? (
    <Text muted accessibilityRole="alert">You’re offline. Loading will resume when you reconnect.</Text>
  ) : children;
}

export function QueryRefreshNotice({ query }: { query: ReadState & { refetch: () => unknown } }) {
  if (query.data === undefined || hasReadError(query)) return null;
  if (query.isPlaceholderData) return <Text muted>Showing results from the previous selection.</Text>;
  if (query.fetchStatus === 'paused') return <Text muted>You’re offline. Showing saved data.</Text>;
  if (!query.isError || query.isFetchNextPageError || query.fetchStatus === 'fetching') return null;

  return (
    <View style={{ gap: space[2], alignItems: 'flex-start' }}>
      <Text muted accessibilityRole="alert">Couldn’t refresh. Showing saved data.</Text>
      <Button title="Retry" variant="outline" size="sm" onPress={() => void query.refetch()} />
    </View>
  );
}
