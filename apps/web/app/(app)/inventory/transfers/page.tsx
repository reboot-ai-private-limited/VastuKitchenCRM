import { Suspense } from 'react';
import { TransfersView } from '@/components/inventory/transfers-view';

export default function TransfersPage() {
  return (
    <Suspense>
      <TransfersView />
    </Suspense>
  );
}
