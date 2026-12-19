import type { PoStatus, ReceiptStatus } from '@vastu/contracts';

export const PO_TONE: Record<PoStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  QUOTATION: 'neutral',
  CONFIRMED: 'info',
  PARTLY_RECEIVED: 'warning',
  RECEIVED: 'success',
  CANCELLED: 'danger',
};
export const RECEIPT_TONE: Record<ReceiptStatus, 'info' | 'success' | 'danger'> = {
  READY: 'info',
  DONE: 'success',
  CANCELLED: 'danger',
};
export const RECEIPT_LABEL: Record<ReceiptStatus, string> = {
  READY: 'Waiting',
  DONE: 'Received',
  CANCELLED: 'Cancelled',
};
