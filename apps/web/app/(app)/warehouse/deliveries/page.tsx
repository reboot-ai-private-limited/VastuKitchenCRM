import { Suspense } from 'react';
import { DeliveriesView } from '@/components/inventory/warehouse-views';

export default function DeliveriesPage() {
  return (
    <Suspense>
      <DeliveriesView />
    </Suspense>
  );
}
