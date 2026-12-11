'use client';

import { ROLE_NAMES, roleLabel } from '@vastu/contracts';
import Link from 'next/link';
import { ErrorState } from '@/components/common/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useStaffOptions } from '@/lib/api/hr';
import { NoteBox, Panel } from '../ui/primitives';

/** HR Masters → Organisation → Roles: the fixed roles and how many active people hold each. */
export function RolesPanel() {
  const q = useStaffOptions();
  const count = (role: string) => (q.data?.items ?? []).filter((u) => u.role === role).length;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Roles</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          A person&apos;s role is their job title and decides what they can open.{' '}
          <Link
            href="/settings?section=permissions"
            className="text-primary underline underline-offset-2"
          >
            Change what each role can open in Settings &rsaquo; Roles and permissions
          </Link>
          .
        </p>
      </div>
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Panel>
          <ul className="divide-y">
            {ROLE_NAMES.map((r) => (
              <li key={r} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{roleLabel(r)}</span>
                <span className="text-muted-foreground tabular text-xs">
                  {r === 'CUSTOMER'
                    ? 'Customers, not staff'
                    : `${count(r)} ${count(r) === 1 ? 'person' : 'people'}`}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <NoteBox>Roles are fixed. A new role needs a change to the app, not a setting.</NoteBox>
    </div>
  );
}
