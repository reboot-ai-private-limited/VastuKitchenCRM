import { Suspense } from 'react';
import { ReceiptsView } from '@/components/inventory/warehouse-views';

export default function ReceiptsPage() {
  return (
    <Suspense>
      <ReceiptsView />
    </Suspense>
  );
}
