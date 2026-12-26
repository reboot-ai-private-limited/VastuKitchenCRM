import { type CutUnit, type UnitChoice } from '@vastu/contracts';
import type { MovementFilter, OrderRef } from './listFilter.js';
import type { OrderChargeInputDto } from '@vastu/contracts';
import type { OrderSource } from '@vastu/contracts';
import type { DeliveryStatus, SoStatus } from '@vastu/contracts';

export interface SoLine {
  id: string;
  productId: string;
  variantId: string;
  quantity: number;
  freeQuantity: number;
  deliveredQuantity: number;
  unitPrice: number;
  discountPercent: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: UnitChoice | null | undefined;
  cutLength?: number | null;
  cutUnit?: CutUnit;
  barLength?: number | null;
  cutWidth?: number | null;
  barWidth?: number | null;
}
export interface SoCustomer {
  id: string | null;
  name: string;
  phone: string | null;
  address: string | null;
}
export interface SalesOrder {
  id: string;
  charges: OrderChargeInputDto[];
  number: string;
  customer: SoCustomer;
  projectId: string | null;
  source: OrderSource;
  status: SoStatus;
  deliveryDate: string | null;
  note: string | null;
  lines: SoLine[];
  createdById: string | null;
  createdAt: Date;
  confirmedAt: Date | null;
}
export interface NewSoLine {
  productId: string;
  variantId: string;
  quantity: number;
  freeQuantity: number;
  unitPrice: number;
  discountPercent: number;
  gstPercent: number;
  per?: number | undefined;
  perName?: string | null | undefined;
  entry?: UnitChoice | null | undefined;
  cutLength?: number | null;
  cutUnit?: CutUnit;
  barLength?: number | null;
  cutWidth?: number | null;
  barWidth?: number | null;
}
export interface NewSo {
  number: string;
  charges?: OrderChargeInputDto[];
  customer: SoCustomer;
  projectId: string | null;
  source?: OrderSource;
  deliveryDate: string | null;
  note: string | null;
  lines: NewSoLine[];
  createdById: string | null;
}
export type SoPatch = Partial<Pick<NewSo, 'customer' | 'projectId' | 'deliveryDate' | 'note' | 'lines' | 'charges'>>;

/** Stock set aside for one delivery line, rack by rack. */
export interface Reservation {
  locationId: string;
  quantity: number;
}
export interface DeliveryLine {
  id: string;
  productId: string;
  variantId: string;
  expected: number;
  reservations: Reservation[];
  delivered: number;
  /** Cut lines: `expected` counts pieces of `cutLength`, and `reservations` hold full bars of `barLength`. */
  cutLength?: number | null;
  barLength?: number | null;
  cutWidth?: number | null;
  barWidth?: number | null;
}
export interface Delivery {
  id: string;
  number: string;
  soId: string;
  status: DeliveryStatus;
  lines: DeliveryLine[];
  doneAt: Date | null;
  doneById: string | null;
  createdAt: Date;
  early?: { reason: string; byId: string; at: Date } | null;
}
export interface NewDelivery {
  number: string;
  soId: string;
  lines: { productId: string; variantId: string; expected: number; cutLength?: number | null; barLength?: number | null; cutWidth?: number | null; barWidth?: number | null }[];
}

export const reservedOf = (l: DeliveryLine): number => l.reservations.reduce((n, r) => n + r.quantity, 0);

export interface SalesRepositoryPort {
  /** Promised to customers and not yet delivered, per variant (confirmed; plus quotations when asked). */
  outgoingByVariant(variantIds: string[], includeDrafts: boolean): Promise<Map<string, number>>;
  nextNumber(prefix: string, year: number): Promise<string>;
  createSo(input: NewSo): Promise<SalesOrder>;
  findSo(id: string): Promise<SalesOrder | null>;
  updateQuotation(id: string, patch: SoPatch): Promise<SalesOrder | null>;
  /** Is any of these sizes on an unfinished order in a cut length? */
  hasOpenCutLines(variantIds: string[]): Promise<boolean>;
  confirmQuotation(id: string, at: Date): Promise<SalesOrder | null>;
  setSoStatus(id: string, status: SoStatus): Promise<void>;
  /** Fills the lines of this product sold the same way (whole, or in this cut length). */
  addDelivered(soId: string, variantId: string, quantity: number, cutLength?: number | null, cutWidth?: number | null): Promise<void>;
  /** Takes goods back off what the order counts as delivered, because a replacement is now expected. */
  takeBackDelivered(soId: string, variantId: string, quantity: number): Promise<void>;
  /** The latest orders with anything delivered, newest first (the pick list for customer returns). */
  deliveredOrders(limit: number): Promise<SalesOrder[]>;
  listSo(
    f: { status?: SoStatus | undefined; projectId?: string | undefined; search?: string | undefined; source?: OrderSource | undefined },
    page: { page: number; pageSize: number },
  ): Promise<{ items: SalesOrder[]; total: number }>;

  createDelivery(input: NewDelivery): Promise<Delivery>;
  findDelivery(id: string): Promise<Delivery | null>;
  deliveriesOfSo(soId: string): Promise<Delivery[]>;
  /** Every order made for a project, with that project. */
  soProjects(): Promise<{ id: string; projectId: string }[]>;
  orderRefs(): Promise<OrderRef[]>;
  /** Which order and products every delivery has, for the filter choices. */
  deliveryIndex(): Promise<{ orderId: string; variantIds: string[] }[]>;
  listDeliveries(
    f: { status?: DeliveryStatus | undefined; excludeSoIds?: string[] | undefined } & MovementFilter,
    page: { page: number; pageSize: number },
  ): Promise<{ items: Delivery[]; total: number }>;
  /** Waiting deliveries that include any of these variants, oldest first (the queue for new stock). */
  readyDeliveriesFor(variantIds: string[]): Promise<Delivery[]>;
  /** Atomic append: concurrent reservers never overwrite each other. */
  addReservations(deliveryId: string, lineId: string, reservations: Reservation[]): Promise<boolean>;
  /** Atomic READY → DONE. Returns the delivery as it was just before (with its reservations); null if not READY. */
  claimDelivery(
    id: string,
    done: { doneById: string; at: Date; delivered: { lineId: string; quantity: number }[]; early?: Delivery['early'] },
  ): Promise<{ before: Delivery; after: Delivery } | null>;
  /**
   * Takes `by` off what a waiting delivery line still expects (goods went straight to the customer
   * another way). Returns the reservations that are no longer needed, to give back; null if it is not waiting.
   */
  trimExpected(deliveryId: string, lineId: string, by: number): Promise<Reservation[] | null>;
  /** Atomic READY → CANCELLED. Returns it as it was (with reservations to give back). */
  cancelDelivery(id: string): Promise<Delivery | null>;
}
