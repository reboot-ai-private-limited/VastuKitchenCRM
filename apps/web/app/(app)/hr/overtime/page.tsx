import { SectionGate } from '@/components/common/section-gate';
import { OvertimeView } from '@/components/hr/overtime/overtime-view';

export default function OvertimePage() {
  return (
    <SectionGate section="attendance">
      <OvertimeView />
    </SectionGate>
  );
}
