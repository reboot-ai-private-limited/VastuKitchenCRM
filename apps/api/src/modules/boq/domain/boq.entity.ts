import type { BoxSize } from '@vastu/contracts';
import type { BoqGroup } from '@vastu/contracts';

export interface BoqLineRecord {
  variantId: string;
  cutTo?: BoxSize | null;
  cutUnits?: number | null;
  group: BoqGroup;
  quantity: number;
  discountPercent: number;
  freeQuantity: number;
  note: string | null;
}

export interface BoqOrdersRecord {
  salesOrderId: string | null;
  purchaseOrderIds: string[];
  createdAt: Date;
}

export interface ProjectBoq {
  projectId: string;
  lines: BoqLineRecord[];
  orders: BoqOrdersRecord | null;
  updatedById: string | null;
  updatedAt: Date | null;
}

/** Who may do what, by role. Admin may always. */
export const ORDER_ROLES = ['ADMIN', 'OFFICE', 'ESTIMATION'] as const;
