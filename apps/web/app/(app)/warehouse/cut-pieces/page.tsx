import { SectionGate } from '@/components/common/section-gate';
import { CutPiecesView } from '@/components/inventory/cut-pieces-view';

export default function WarehouseCutPiecesPage() {
  return (
    <SectionGate section={['warehouse', 'stocks']}>
      <CutPiecesView />
    </SectionGate>
  );
}
