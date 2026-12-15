import { SectionGate } from '@/components/common/section-gate';
import { LeadsPool } from '@/components/leads/leads-pool';

export default function LeadsPoolPage() {
  return (
    <SectionGate section="leads">
      <LeadsPool />
    </SectionGate>
  );
}
