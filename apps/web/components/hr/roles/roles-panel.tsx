'use client';

import { STAFF_ROLES, type StaffRole } from '@vastu/contracts';
import Link from 'next/link';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useDesignationList } from '@/lib/api/hr';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/hr';
import { rolesOverview } from '@/lib/hr-roles';

/**
 * The roles an employee can work as: what the app lets them do. A person is given a designation,
 * and the designation says which role; this list shows who works as what.
 */
export function RolesPanel() {
  const q = useDesignationList(true);
  const { user } = useAuth();
  const rows = rolesOverview(STAFF_ROLES, q.data ?? []);
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Roles</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          What each kind of employee can open and do in the app. You do not choose a role for a
          person: choose their designation, and it says what they work as.
        </p>
      </div>
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ul className="bg-card divide-y rounded-xl border">
          {rows.map((r) => (
            <li key={r.role} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
              <span className="w-44 font-medium">{ROLE_LABEL[r.role as StaffRole]}</span>
              <span className="text-muted-foreground w-20 text-xs tabular-nums">
                {r.people} {r.people === 1 ? 'person' : 'people'}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-1">
                {r.designations.length === 0 ? (
                  <span className="text-muted-foreground text-xs">No designation uses it yet</span>
                ) : (
                  r.designations.map((d) => (
                    <Link
                      key={d}
                      href="/hr-settings?section=designations"
                      className="bg-muted text-muted-foreground hover:text-foreground rounded-full px-2 py-0.5 text-[11px]"
                    >
                      {d}
                    </Link>
                  ))
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {user?.role === 'ADMIN' && (
        <p className="text-muted-foreground text-xs">
          What each role may open is set in{' '}
          <Link href="/settings?section=permissions" className="underline">
            Settings → Roles and permissions
          </Link>
          .
        </p>
      )}
    </div>
  );
}
