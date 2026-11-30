'use client';

import { useParams } from 'next/navigation';
import { SectionGate } from '@/components/common/section-gate';
import { ProposalScreen } from '@/components/proposals/proposal-screen';

export default function ProposalPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <SectionGate section="proposals">
      <ProposalScreen id={id} />
    </SectionGate>
  );
}
