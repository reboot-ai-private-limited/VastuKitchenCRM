import type { ReactNode } from 'react';
import { View } from 'react-native';
import { DEFAULT_MATRIX, type Section } from '@vastu/contracts';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/theme';
import { useMyPermissions } from '@/features/hr/use-hr';
import { useSession } from '@/lib/auth/session';

/**
 * Shows a screen only to teams the roles & permissions grid lets into `section`. The server checks
 * the same; this only keeps people from a page that would show errors. The built-in defaults apply
 * while the person's row loads.
 */
export function SectionGate({ section, children }: { section: Section; children: ReactNode }) {
  const { user } = useSession();
  const perms = useMyPermissions();
  const row = user && user.role !== 'CUSTOMER' ? (perms.data ?? DEFAULT_MATRIX[user.role]) : undefined;
  if (user?.role === 'ADMIN' || (row && row[section].level !== 'NONE')) return <>{children}</>;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] }}>
      <Text muted style={{ textAlign: 'center' }} accessibilityRole="alert">
        Not available for your role
      </Text>
    </View>
  );
}
