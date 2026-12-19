import { Suspense } from 'react';
import { SalesView } from '@/components/inventory/sales-view';

export default function SalesPage() {
  return (
    <Suspense>
      <SalesView />
    </Suspense>
  );
}
