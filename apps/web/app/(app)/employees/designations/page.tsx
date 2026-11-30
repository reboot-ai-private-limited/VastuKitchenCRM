import { SectionGate } from '@/components/common/section-gate';
import { DesignationsView } from '@/components/hr/designations-view';

export default function DesignationsPage() {
  return (
    <SectionGate section="employees">
      <DesignationsView />
    </SectionGate>
  );
}
