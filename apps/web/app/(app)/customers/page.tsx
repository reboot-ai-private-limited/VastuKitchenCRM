import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { CustomersView } from '@/components/customers/customers-view';

/** Customers: people with an account and their projects. Admin, Sales and Office (matches the sidebar). */
export default function CustomersPage() {
  return (
    <SectionGate section="customers">
      <Suspense>
        <CustomersView />
      </Suspense>
    </SectionGate>
  );
}
