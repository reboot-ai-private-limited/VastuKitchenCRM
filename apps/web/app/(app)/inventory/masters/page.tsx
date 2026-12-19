import { Suspense } from 'react';
import { MastersView } from '@/components/inventory/masters-view';

export default function MastersPage() {
  return (
    <Suspense>
      <MastersView />
    </Suspense>
  );
}
