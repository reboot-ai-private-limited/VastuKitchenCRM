import { SectionGate } from '@/components/common/section-gate';
import { ReportsView } from '@/components/hr/reports/reports-view';

export default function ReportsPage() {
  return (
    <SectionGate section="employees">
      <ReportsView />
    </SectionGate>
  );
}
