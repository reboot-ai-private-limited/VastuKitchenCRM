'use client';

import { useParams } from 'next/navigation';
import { SectionGate } from '@/components/common/section-gate';
import { LeadDetail } from '@/components/leads/lead-detail';

export default function LeadPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <SectionGate section="leads">
      <LeadDetail id={id} />
    </SectionGate>
  );
}
