import { SectionGate } from '@/components/common/section-gate';
import { LettersView } from '@/components/hr/documents/letters-view';

export default function DocumentsPage() {
  return (
    <SectionGate section="employees">
      <LettersView />
    </SectionGate>
  );
}
