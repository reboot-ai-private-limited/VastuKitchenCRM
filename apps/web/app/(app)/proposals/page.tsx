import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { ProposalsView } from '@/components/proposals/proposals-view';

/** Proposals: the design files (images, videos, PDFs) and quoted amount sent to a lead. */
export default function ProposalsPage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <ProposalsView kind="FILES" />
      </Suspense>
    </SectionGate>
  );
}
