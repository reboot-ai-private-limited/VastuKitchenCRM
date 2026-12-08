import { useCanGoBack, useRouter } from 'expo-router';
import type { StaffTabKey } from '@/constants/roles';
import { useStaffTabs } from './use-open-counts';

/**
 * Returns a back handler for staff tab screens when they are NOT in the user's primary bottom bar
 * (i.e. opened as a hidden tab from More), so tapping the header arrow steps back 1 tab.
 */
export function useHiddenTabBack(tab: StaffTabKey): (() => void) | undefined {
  const { tabs } = useStaffTabs();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  if (tabs.includes(tab) || !canGoBack) return undefined;
  return () => router.back();
}
