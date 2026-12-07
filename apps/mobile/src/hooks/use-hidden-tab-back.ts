import { useCanGoBack, useRouter } from 'expo-router';
import { isStaffRole, STAFF_PRIMARY_TABS, type StaffTabKey } from '@/constants/roles';
import { useSession } from '@/lib/auth/session';

/**
 * Returns a back handler for staff tab screens when they are NOT in the user's primary bottom bar
 * (i.e. opened as a hidden tab from More), so tapping the header arrow steps back 1 tab.
 */
export function useHiddenTabBack(tab: StaffTabKey): (() => void) | undefined {
  const { user } = useSession();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const role = user && isStaffRole(user.role) ? user.role : 'ADMIN';
  if (STAFF_PRIMARY_TABS[role].includes(tab) || !canGoBack) return undefined;
  return () => router.back();
}
