import { SectionGate } from '@/components/common/section-gate';
import { Suspense } from 'react';
import { RackView } from '@/components/inventory/rack-view';

export default function RacksPage() {
  return (
    <SectionGate section={['warehouse', 'stocks']}>
      <Suspense>
        <RackView />
      </Suspense>
    </SectionGate>
  );
}
