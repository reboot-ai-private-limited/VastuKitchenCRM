'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProductDetailView } from '@/components/inventory/product-detail-view';

export default function ProductPage() {
  const { productId } = useParams<{ productId: string }>();
  return (
    <Suspense>
      <ProductDetailView productId={productId} />
    </Suspense>
  );
}
