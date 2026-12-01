import { SectionGate } from '@/components/common/section-gate';
import { LeaveView } from '@/components/hr/leave/leave-view';

export default function LeavePage() {
  return (
    <SectionGate section="leave">
      <LeaveView />
    </SectionGate>
  );
}
