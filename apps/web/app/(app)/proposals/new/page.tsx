'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { NewFilesProposalScreen } from '@/components/proposals/proposal-screen';

function Inner() {
  const params = useSearchParams();
  return <NewFilesProposalScreen key={params.toString()} leadId={params.get('leadId')} />;
}

/** A new proposal (design files + quoted amount) for a lead. */
export default function NewProposalPage() {
  return (
    <SectionGate section="proposals">
      <Suspense>
        <Inner />
      </Suspense>
    </SectionGate>
  );
}
