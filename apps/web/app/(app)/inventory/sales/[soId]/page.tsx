'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { SoDetailView } from '@/components/inventory/so-detail-view';

export default function SoPage() {
  const { soId } = useParams<{ soId: string }>();
  return (
    <Suspense>
      <SoDetailView soId={soId} />
    </Suspense>
  );
}
