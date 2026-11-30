'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { NewProposalScreen } from '@/components/proposals/proposal-screen';

function Inner() {
  return <NewProposalScreen leadId={useSearchParams().get('leadId')} />;
}

export default function NewProposalPage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <Inner />
      </Suspense>
    </SectionGate>
  );
}
