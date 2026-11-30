import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { SalaryView } from '@/components/hr/salary-view';

export default function SalaryPage() {
  return (
    <SectionGate section="salary">
      <Suspense>
        <SalaryView />
      </Suspense>
    </SectionGate>
  );
}
