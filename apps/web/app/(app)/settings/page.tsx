import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { SettingsView } from '@/components/settings/settings-view';

export default function SettingsPage() {
  return (
    <SectionGate section="settings">
      <Suspense>
        <SettingsView />
      </Suspense>
    </SectionGate>
  );
}
