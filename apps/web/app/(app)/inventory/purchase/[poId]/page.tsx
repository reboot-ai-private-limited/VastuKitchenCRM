'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { PoDetailView } from '@/components/inventory/po-detail-view';

export default function PoPage() {
  const { poId } = useParams<{ poId: string }>();
  return (
    <Suspense>
      <PoDetailView poId={poId} />
    </Suspense>
  );
}
