import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';
import { colors } from '@/constants/theme';

type Props = Omit<RefreshControlProps, 'refreshing' | 'onRefresh'> & {
  /** Resolves when the reload is done; the spinner stays until then. */
  onRefresh: () => Promise<unknown>;
};

/**
 * Pull-to-refresh whose spinner shows only while a pull the person made is running.
 *
 * Tying `refreshing` to a query's `isRefetching` makes the spinner appear on its own on every
 * background reload (polling, focus, reconnect, a saved cache refreshing at launch, a change after
 * a save), over data that is already on screen, and on iOS it can leave the list pulled down.
 *
 * Other props (`style`, and the children the ScrollView passes on Android) go to RefreshControl.
 */
export function PullRefresh({ onRefresh, tintColor = colors.primary, ...rest }: Props) {
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const run = useCallback(async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } catch {
      // Each screen already shows its own load errors.
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }, [onRefresh]);

  return (
    <RefreshControl
      {...rest}
      refreshing={refreshing}
      onRefresh={() => void run()}
      tintColor={tintColor}
    />
  );
}
