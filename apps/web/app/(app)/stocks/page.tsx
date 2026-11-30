import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { StocksView } from '@/components/stocks/stocks-view';

/** Stock is for Admin and Office. Cosmetic gate: the API refuses everyone else. */
export default function StocksPage() {
  return (
    <SectionGate section="stocks">
      <Suspense>
        <StocksView />
      </Suspense>
    </SectionGate>
  );
}
