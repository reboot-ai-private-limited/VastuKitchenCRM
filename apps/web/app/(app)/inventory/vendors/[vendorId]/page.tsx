'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { VendorDetailView } from '@/components/inventory/vendor-detail-view';

export default function VendorPage() {
  const { vendorId } = useParams<{ vendorId: string }>();
  return (
    <Suspense>
      <VendorDetailView vendorId={vendorId} />
    </Suspense>
  );
}
