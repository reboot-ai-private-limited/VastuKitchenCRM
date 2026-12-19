import type { DeliveryAvailability, DeliveryStatus, PoStatus, ReceiptStatus, SoStatus } from '@vastu/contracts';

export const PO_TONE: Record<PoStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  QUOTATION: 'neutral',
  CONFIRMED: 'info',
  PARTLY_RECEIVED: 'warning',
  RECEIVED: 'success',
  CLOSED_SHORT: 'warning',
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

export const SO_TONE: Record<SoStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  QUOTATION: 'neutral',
  CONFIRMED: 'info',
  PARTLY_DELIVERED: 'warning',
  DELIVERED: 'success',
  CLOSED_SHORT: 'warning',
  CANCELLED: 'danger',
};
/** A waiting delivery says whether its stock is all set aside, some of it, or none. */
export const DELIVERY_STATE = (
  status: DeliveryStatus,
  availability: DeliveryAvailability,
): { label: string; tone: 'info' | 'success' | 'danger' | 'warning' | 'neutral' } => {
  if (status === 'DONE') return { label: 'Delivered', tone: 'success' };
  if (status === 'CANCELLED') return { label: 'Cancelled', tone: 'danger' };
  if (availability === 'READY') return { label: 'Ready', tone: 'info' };
  if (availability === 'PARTIAL') return { label: 'Part in stock', tone: 'warning' };
  return { label: 'Waiting for stock', tone: 'neutral' };
};
