import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { PayrollView } from '@/components/hr/payroll/payroll-view';

export default function SalaryPage() {
  return (
    <SectionGate section="salary">
      <Suspense>
        <PayrollView />
      </Suspense>
    </SectionGate>
  );
}
