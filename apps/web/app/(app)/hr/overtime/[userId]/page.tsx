import { SectionGate } from '@/components/common/section-gate';
import { OvertimePerson } from '@/components/hr/overtime/overtime-person';

export default async function OvertimePersonPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return (
    <SectionGate section="attendance">
      <OvertimePerson userId={userId} />
    </SectionGate>
  );
}
