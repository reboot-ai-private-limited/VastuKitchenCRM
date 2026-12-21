'use client';

import type { ReactNode } from 'react';
import type { Section } from '@vastu/contracts';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { NotFoundView } from './not-found-view';

/**
 * Shows a page only to roles the roles & permissions matrix lets into `section`. Cosmetic: the API
 * checks the same matrix. Customers never pass (staff pages).
 */
export function SectionGate({ section, children }: { section: Section | readonly Section[]; children: ReactNode }) {
  const sections = typeof section === 'string' ? [section] : section;
  const { user } = useAuth();
  const perms = useMyPermissions();
  if (!user || user.role === 'CUSTOMER') return <NotFoundView />;
  if (user.role === 'ADMIN') return <>{children}</>;
  if (perms.isPending)
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  if (!sections.some((s) => (perms.data?.[s]?.level ?? 'NONE') !== 'NONE')) return <NotFoundView />;
  return <>{children}</>;
}
