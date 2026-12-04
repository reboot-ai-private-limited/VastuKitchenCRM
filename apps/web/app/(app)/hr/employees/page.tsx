import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { EmployeesView } from '@/components/hr/employees-view';

export default function EmployeesPage() {
  return (
    <SectionGate section="employees">
      <Suspense>
        <EmployeesView />
      </Suspense>
    </SectionGate>
  );
}
