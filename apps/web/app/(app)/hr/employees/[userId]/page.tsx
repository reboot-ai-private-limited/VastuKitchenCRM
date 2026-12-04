import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { EmployeeProfilePage } from '@/components/hr/profile/employee-profile-page';

export default async function EmployeePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return (
    <SectionGate section="employees">
      <Suspense>
        <EmployeeProfilePage userId={userId} />
      </Suspense>
    </SectionGate>
  );
}
