import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { ProposalsView } from '@/components/proposals/proposals-view';

/** Brochures: the template documents sent early (no pricing). */
export default function BrochuresPage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <ProposalsView kind="BROCHURE" />
      </Suspense>
    </SectionGate>
  );
}
