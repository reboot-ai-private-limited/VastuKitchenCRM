import { Suspense } from 'react';
import { PurchaseView } from '@/components/inventory/purchase-view';

export default function PurchasePage() {
  return (
    <Suspense>
      <PurchaseView />
    </Suspense>
  );
}
