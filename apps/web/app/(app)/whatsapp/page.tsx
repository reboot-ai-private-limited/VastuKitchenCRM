import { Suspense } from 'react';
import { SectionGate } from '@/components/common/section-gate';
import { WhatsappView } from '@/components/whatsapp/whatsapp-view';

/** WhatsApp inbox backed by /api/whatsapp. */
export default function WhatsappPage() {
  return (
    <SectionGate section="whatsapp">
      <Suspense>
        <WhatsappView />
      </Suspense>
    </SectionGate>
  );
}
