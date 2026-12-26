import type { MovementFilter, OrderRef } from './listFilter.js';
import { type OrderChargeInputDto, type UnitChoice } from '@vastu/contracts';
import type { OrderSource, PoCustomerDto, PoStatus, ReceiptStatus } from '@vastu/contracts';

export interface PoLine {
  id: string;
  productId: string;
  variantId: string;
  quantity: number;
  receivedQuantity: number;
  unitPrice: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: UnitChoice | null | undefined;
}

export interface PurchaseOrder {
  id: string;
  charges: OrderChargeInputDto[];
  number: string;
  vendorId: string;
  status: PoStatus;
  expectedDate: string | null;
  note: string | null;
  lines: PoLine[];
  createdById: string | null;
  /** The customer's sales order this was bought for (from a project BOQ), if any. */
  salesOrderId: string | null;
  source: OrderSource;
  customer: PoCustomerDto | null;
  projectId: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
}

export interface NewPoLine {
  productId: string;
  variantId: string;
  quantity: number;
  unitPrice: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: UnitChoice | null | undefined;
}
export interface NewPo {
  number: string;
  charges?: OrderChargeInputDto[];
  vendorId: string;
  expectedDate: string | null;
  note: string | null;
  lines: NewPoLine[];
  createdById: string | null;
  salesOrderId?: string | null;
  source?: OrderSource;
  customer?: PoCustomerDto | null;
  projectId?: string | null;
}
export type PoPatch = Partial<Pick<NewPo, 'vendorId' | 'expectedDate' | 'note' | 'lines' | 'charges' | 'customer' | 'projectId'>>;

export interface ReceiptLine {
  id: string;
  productId: string;
  variantId: string;
  expected: number;
  received: number;
}
export interface Receipt {
  id: string;
  number: string;
  poId: string;
  status: ReceiptStatus;
  lines: ReceiptLine[];
  locationId: string | null;
  doneAt: Date | null;
  doneById: string | null;
  createdAt: Date;
}
export interface NewReceipt {
  number: string;
  poId: string;
  lines: { productId: string; variantId: string; expected: number }[];
}

export interface PurchaseRepositoryPort {
  /** Ordered from vendors and not yet received, per variant (confirmed orders; plus quotations when asked). */
  incomingByVariant(variantIds: string[], includeDrafts: boolean): Promise<Map<string, number>>;
  /** `PO/2026/0001`: an atomic counter per prefix and year. */
  nextNumber(prefix: string, year: number): Promise<string>;
  createPo(input: NewPo): Promise<PurchaseOrder>;
  findPo(id: string): Promise<PurchaseOrder | null>;
  /** Only while the order is still a quotation; null when it no longer is. */
  updateQuotation(id: string, patch: PoPatch): Promise<PurchaseOrder | null>;
  /** Moves a quotation to confirmed; null when it was not a quotation. */
  confirmQuotation(id: string, at: Date): Promise<PurchaseOrder | null>;
  setPoStatus(id: string, status: PoStatus): Promise<void>;
  addReceived(poId: string, variantId: string, quantity: number): Promise<void>;
  /** Takes goods back off what the order counts as received, because a replacement is now expected. */
  takeBackReceived(poId: string, variantId: string, quantity: number): Promise<void>;
  /** The latest orders with anything received, newest first (the pick list for vendor returns). */
  receivedOrders(limit: number): Promise<PurchaseOrder[]>;
  listPo(
    f: { status?: PoStatus | undefined; vendorId?: string | undefined; vendorIds?: string[] | undefined; source?: OrderSource | undefined; search?: string | undefined },
    page: { page: number; pageSize: number },
  ): Promise<{ items: PurchaseOrder[]; total: number }>;

  createReceipt(input: NewReceipt): Promise<Receipt>;
  findReceipt(id: string): Promise<Receipt | null>;
  receiptsOfPo(poId: string): Promise<Receipt[]>;
  orderRefs(): Promise<OrderRef[]>;
  /** Which order and products every receipt has, for the filter choices. */
  receiptIndex(): Promise<{ orderId: string; variantIds: string[] }[]>;
  listReceipts(
    f: { status?: ReceiptStatus | undefined } & MovementFilter,
    page: { page: number; pageSize: number },
  ): Promise<{ items: Receipt[]; total: number }>;
  /** Atomic READY → DONE; null when someone else already did it. */
  claimReceipt(
    id: string,
    done: { locationId: string; doneById: string; at: Date; received: { lineId: string; quantity: number }[] },
  ): Promise<Receipt | null>;
  /** Atomic READY → CANCELLED. */
  cancelReceipt(id: string): Promise<Receipt | null>;
}
