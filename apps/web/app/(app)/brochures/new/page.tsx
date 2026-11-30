'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { NewProposalScreen } from '@/components/proposals/proposal-screen';

function Inner() {
  return <NewProposalScreen leadId={useSearchParams().get('leadId')} />;
}

/** A new brochure (template, no pricing) for a lead. */
export default function NewBrochurePage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <Inner />
      </Suspense>
    </SectionGate>
  );
}
