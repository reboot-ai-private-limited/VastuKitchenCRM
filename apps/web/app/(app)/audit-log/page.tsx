import { Suspense } from 'react';
import { RoleGate } from '@/components/common/role-gate';
import { AuditLogView } from '@/components/inventory/audit-log-view';

/** Super admin only. Cosmetic gate for Admin: the API refuses everyone who is not a Super admin. */
export default function AuditLogPage() {
  return (
    <RoleGate roles={['ADMIN']}>
      <Suspense>
        <AuditLogView />
      </Suspense>
    </RoleGate>
  );
}
