import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { ProposalsView } from '@/components/proposals/proposals-view';

export default function ProposalsPage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <ProposalsView />
      </Suspense>
    </SectionGate>
  );
}
