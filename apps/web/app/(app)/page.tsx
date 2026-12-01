'use client';

import { useRouter } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { DashboardView } from '@/components/dashboard/dashboard-view';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { landingFor } from '@/lib/nav';

/** The dashboard is for roles granted `dashboard` access; everyone else is sent to their own home page. */
export default function HomePage() {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const router = useRouter();
  const isStaff = !!user && user.role !== 'CUSTOMER';
  const ready = user?.role === 'ADMIN' || user?.role === 'CUSTOMER' || !perms.isPending;
  const allowed =
    user?.role === 'ADMIN' ||
    (isStaff && (perms.data ? perms.data.dashboard.level !== 'NONE' : user.role === 'HR'));

  useEffect(() => {
    if (user && ready && !allowed) router.replace(landingFor(user.role));
  }, [user, ready, allowed, router]);

  if (!ready || !allowed) return null;
  return (
    <Suspense>
      <DashboardView />
    </Suspense>
  );
}
