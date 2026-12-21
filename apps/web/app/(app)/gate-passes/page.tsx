import { GatePassesView } from '@/components/gatepass/gate-passes-view';
import { SectionGate } from '@/components/common/section-gate';

export default function GatePassesPage() {
  return (
    <SectionGate section="gatePass">
      <GatePassesView />
    </SectionGate>
  );
}
