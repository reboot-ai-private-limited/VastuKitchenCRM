import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { GenerateLetter } from '@/components/hr/documents/letter-pages';

export default function NewLetterPage() {
  return (
    <SectionGate section="employees">
      <Suspense>
        <GenerateLetter />
      </Suspense>
    </SectionGate>
  );
}
