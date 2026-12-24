import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { DamagedView } from '@/components/inventory/damaged-view';

export default function WarehouseDamagedPage() {
  return (
    <SectionGate section={['warehouse', 'stocks']}>
      <Suspense>
        <DamagedView />
      </Suspense>
    </SectionGate>
  );
}
