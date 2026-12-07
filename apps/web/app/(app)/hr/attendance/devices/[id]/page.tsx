import { SectionGate } from '@/components/common/section-gate';
import { DevicePeople } from '@/components/hr/biometric/device-people';

export default async function DevicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <SectionGate section="employees">
      <DevicePeople deviceId={id} />
    </SectionGate>
  );
}
