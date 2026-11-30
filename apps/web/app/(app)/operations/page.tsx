import { Suspense } from 'react';
import { RoleGate } from '@/components/common/role-gate';
import { OpsQueueView } from '@/components/operations/ops-queue-view';

/** Production queue / board. The API narrows what each person sees (lib/nav.ts lists the roles). */
export default function OperationsPage() {
  return (
    <RoleGate
      roles={[
        'ADMIN',
        'SALES',
        'DESIGNER',
        'OFFICE',
        'PRODUCTION',
        'FACTORY',
        'DISPATCH',
        'ACCOUNTS',
        'INSTALLATION',
      ]}
    >
      <Suspense>
        <OpsQueueView />
      </Suspense>
    </RoleGate>
  );
}
