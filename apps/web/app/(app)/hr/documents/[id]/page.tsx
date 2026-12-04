import { SectionGate } from '@/components/common/section-gate';
import { LetterPage } from '@/components/hr/documents/letter-pages';

export default async function LetterRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <SectionGate section="employees">
      <LetterPage id={id} />
    </SectionGate>
  );
}
