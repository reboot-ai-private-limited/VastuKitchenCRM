import { SectionGate } from '@/components/common/section-gate';
import { Suspense } from 'react';
import { DeliveriesView } from '@/components/inventory/warehouse-views';

export default function DeliveriesPage() {
  return (
    <SectionGate section={['deliveries', 'stocks']}>
      <Suspense>
        <DeliveriesView />
      </Suspense>
    </SectionGate>
  );
}
