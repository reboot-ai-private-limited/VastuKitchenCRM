import { SectionGate } from '@/components/common/section-gate';
import { Suspense } from 'react';
import { StockReportView } from '@/components/inventory/stock-report-view';

export default function StockPage() {
  return (
    <SectionGate section={['warehouse', 'stocks']}>
      <Suspense>
        <StockReportView />
      </Suspense>
    </SectionGate>
  );
}
