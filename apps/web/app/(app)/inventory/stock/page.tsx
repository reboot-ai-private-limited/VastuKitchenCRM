import { Suspense } from 'react';
import { StockReportView } from '@/components/inventory/stock-report-view';

export default function StockPage() {
  return (
    <Suspense>
      <StockReportView />
    </Suspense>
  );
}
