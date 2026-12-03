import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { HrSettingsView } from '@/components/hr/hr-settings-view';

export default function HrSettingsPage() {
  return (
    <SectionGate section="hrSettings">
      <Suspense>
        <HrSettingsView />
      </Suspense>
    </SectionGate>
  );
}
