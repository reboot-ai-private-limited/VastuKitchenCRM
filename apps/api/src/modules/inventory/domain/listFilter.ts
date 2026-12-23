/** One order, as far as filtering its receipts or deliveries needs. */
export interface OrderRef {
  id: string;
  number: string;
  /** Vendor (purchase) or customer (sales). */
  partyId: string | null;
  /** Null for purchase orders: the vendor's name lives in Masters. */
  partyName: string | null;
  projectId: string | null;
}

/** Narrows a list of receipts or deliveries. Every part given must hold. */
export interface MovementFilter {
  orderIds?: string[] | undefined;
  variantId?: string | undefined;
  /** By the day it was done, or the day it was opened while it waits. */
  from?: Date | undefined;
  to?: Date | undefined;
  /** Free text: the document's number, or one of these orders or products. */
  match?: { text: string; orderIds: string[]; variantIds: string[] } | undefined;
}
