import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { OnboardingWizard } from '@/components/hr/onboarding/onboarding-wizard';

export default function OnboardPage() {
  return (
    <SectionGate section="employees">
      <Suspense>
        <OnboardingWizard />
      </Suspense>
    </SectionGate>
  );
}
