import { Suspense } from 'react';
import { ProductsView } from '@/components/inventory/products-view';

export default function ProductsPage() {
  return (
    <Suspense>
      <ProductsView />
    </Suspense>
  );
}
