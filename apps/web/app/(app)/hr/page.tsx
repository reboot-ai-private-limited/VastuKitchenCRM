'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { hrLanding, hrTabsFor } from '@/lib/hr-nav';

/** /hr opens the first tab the person may use: the overview for HR, their own attendance for staff. */
export default function HrIndex() {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const router = useRouter();
  useEffect(() => {
    if (!user || (user.role !== 'ADMIN' && perms.isPending)) return;
    router.replace(hrLanding(hrTabsFor(user.role, perms.data)));
  }, [user, perms.isPending, perms.data, router]);
  return null;
}
