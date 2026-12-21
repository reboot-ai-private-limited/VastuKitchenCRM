import { SectionGate } from '@/components/common/section-gate';
import { Suspense } from 'react';
import { ReceiptsView } from '@/components/inventory/warehouse-views';

export default function ReceiptsPage() {
  return (
    <SectionGate section={['receipts', 'stocks']}>
      <Suspense>
        <ReceiptsView />
      </Suspense>
    </SectionGate>
  );
}
