import { Suspense } from 'react';
import { RackView } from '@/components/inventory/rack-view';

export default function RacksPage() {
  return (
    <Suspense>
      <RackView />
    </Suspense>
  );
}
