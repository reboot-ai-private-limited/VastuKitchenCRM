import { SectionGate } from '@/components/common/section-gate';
import { WhatsappView } from '@/components/whatsapp/whatsapp-view';

/** DEMO: simulated WhatsApp chat. See lib/whatsapp-demo.ts. */
export default function WhatsappPage() {
  return (
    <SectionGate section="whatsapp">
      <WhatsappView />
    </SectionGate>
  );
}
