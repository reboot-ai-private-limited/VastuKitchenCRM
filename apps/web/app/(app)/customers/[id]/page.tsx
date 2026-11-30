'use client';

import { useParams } from 'next/navigation';
import { SectionGate } from '@/components/common/section-gate';
import { CustomerDetail } from '@/components/customers/customer-detail';

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <SectionGate section="customers">
      <CustomerDetail id={id} />
    </SectionGate>
  );
}
