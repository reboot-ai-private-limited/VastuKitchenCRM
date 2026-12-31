import type { ErrorBoundaryProps } from 'expo-router';
import { Button, Text, View } from 'react-native';
import { APP_VERSION } from '@/lib/app-config/installed-version';
import { queryClient } from '@/lib/query/client';

export function LeadErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text accessibilityRole="alert">Couldn’t display this lead information. Try reloading it.</Text>
      <Text selectable>App {APP_VERSION} · {error.name}</Text>
      <Button
        title="Reload leads"
        onPress={() => {
          queryClient.removeQueries({ queryKey: ['leads'], type: 'inactive' });
          void retry();
        }}
      />
    </View>
  );
}
