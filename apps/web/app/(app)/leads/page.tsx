import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { LeadsView } from '@/components/leads/leads-view';

export default function LeadsPage() {
  return (
    <SectionGate section="leads">
      <Suspense>
        <LeadsView />
      </Suspense>
    </SectionGate>
  );
}
