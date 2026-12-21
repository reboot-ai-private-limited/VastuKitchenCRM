import { Suspense } from 'react';
import { MovesView } from '@/components/inventory/warehouse-views';

export default function MovesPage() {
  return (
    <Suspense>
      <MovesView />
    </Suspense>
  );
}
