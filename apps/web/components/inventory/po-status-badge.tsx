import {
  PO_STATUS_LABEL,
  SO_STATUS_LABEL,
  type DeliveryAvailability,
  type DeliveryStatus,
  type PoStatus,
  type ReceiptStatus,
  type SoStatus,
} from '@vastu/contracts';
import { StatusBadge } from '@/components/common/status-badge';
import { DELIVERY_STATE, PO_TONE, RECEIPT_LABEL, RECEIPT_TONE, SO_TONE } from '@/lib/inventory-status';

export const PoStatusBadge = ({ status }: { status: PoStatus }) => (
  <StatusBadge kind="tone" tone={PO_TONE[status]} label={PO_STATUS_LABEL[status]} />
);
export const ReceiptStatusBadge = ({ status, partial }: { status: ReceiptStatus; partial?: boolean }) => partial ? (
  <StatusBadge kind="tone" tone="warning" label="Partially Received" />
) : (
  <StatusBadge kind="tone" tone={RECEIPT_TONE[status]} label={RECEIPT_LABEL[status]} />
);
export const SoStatusBadge = ({ status }: { status: SoStatus }) => (
  <StatusBadge kind="tone" tone={SO_TONE[status]} label={SO_STATUS_LABEL[status]} />
);
export const DeliveryStatusBadge = ({ status, availability }: { status: DeliveryStatus; availability: DeliveryAvailability }) => {
  const s = DELIVERY_STATE(status, availability);
  return <StatusBadge kind="tone" tone={s.tone} label={s.label} />;
};
