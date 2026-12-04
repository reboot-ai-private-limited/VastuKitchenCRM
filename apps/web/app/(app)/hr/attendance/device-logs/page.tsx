import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { DeviceLogs } from '@/components/hr/biometric/device-logs';

export default function DeviceLogsPage() {
  return (
    <SectionGate section="attendance">
      <Suspense>
        <DeviceLogs />
      </Suspense>
    </SectionGate>
  );
}
