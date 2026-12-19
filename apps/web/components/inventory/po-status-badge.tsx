import { PO_STATUS_LABEL, type PoStatus, type ReceiptStatus } from '@vastu/contracts';
import { StatusBadge } from '@/components/common/status-badge';
import { PO_TONE, RECEIPT_LABEL, RECEIPT_TONE } from '@/lib/inventory-status';

export const PoStatusBadge = ({ status }: { status: PoStatus }) => (
  <StatusBadge kind="tone" tone={PO_TONE[status]} label={PO_STATUS_LABEL[status]} />
);
export const ReceiptStatusBadge = ({ status }: { status: ReceiptStatus }) => (
  <StatusBadge kind="tone" tone={RECEIPT_TONE[status]} label={RECEIPT_LABEL[status]} />
);
