import { SectionGate } from '@/components/common/section-gate';
import { HrOverview } from '@/components/hr/overview/hr-overview';

export default function HrOverviewPage() {
  return (
    <SectionGate section="employees">
      <HrOverview />
    </SectionGate>
  );
}
