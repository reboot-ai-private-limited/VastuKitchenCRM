'use client';

import { STAFF_ROLES, type StaffRole } from '@vastu/contracts';
import Link from 'next/link';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel, Pill } from '../ui/primitives';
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
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead>Designations that use it</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.role}>
                  <TableCell className="font-medium">{ROLE_LABEL[r.role as StaffRole]}</TableCell>
                  <TableCell className="tabular text-right">{r.people}</TableCell>
                  <TableCell>
                    {r.designations.length === 0 ? (
                      <span className="text-muted-foreground">None yet</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {r.designations.map((d) => (
                          <Link key={d} href="/hr/masters?section=designations">
                            <Pill>{d}</Pill>
                          </Link>
                        ))}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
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
