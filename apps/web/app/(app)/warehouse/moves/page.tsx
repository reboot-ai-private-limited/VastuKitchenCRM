import { SectionGate } from '@/components/common/section-gate';
import { Suspense } from 'react';
import { MovesView } from '@/components/inventory/warehouse-views';

export default function MovesPage() {
  return (
    <SectionGate section={['moves', 'stocks']}>
      <Suspense>
        <MovesView />
      </Suspense>
    </SectionGate>
  );
}
