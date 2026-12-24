import type { ReturnKind, ReturnStatus } from '@vastu/contracts';

export interface ReturnLine {
  productId: string;
  variantId: string;
  quantity: number;
  /** Part of `quantity` that did not go back into stock. */
  damaged: number;
  locationId: string | null;
}

export interface StockReturn {
  id: string;
  number: string;
  kind: ReturnKind;
  status: ReturnStatus;
  /** Sales order (CUSTOMER) or purchase order (VENDOR). */
  orderId: string;
  orderNumber: string;
  partyId: string | null;
  partyName: string;
  projectId: string | null;
  lines: ReturnLine[];
  reason: string | null;
  replacementId: string | null;
  replacementNumber: string | null;
  requestId: string | null;
  byId: string;
  at: Date;
  cancelledById: string | null;
  cancelledAt: Date | null;
}

export type NewStockReturn = Omit<
  StockReturn,
  'id' | 'status' | 'replacementId' | 'replacementNumber' | 'cancelledById' | 'cancelledAt'
>;

export interface ReturnFilter {
  kind?: ReturnKind | undefined;
  orderId?: string | undefined;
  partyId?: string | undefined;
  projectId?: string | undefined;
  variantId?: string | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  /** Free text: return or order number, customer/vendor, or one of these products or projects. */
  match?: { text: string; variantIds: string[]; projectIds: string[] } | undefined;
  /** Hide returns of these projects (teams that wait for payment). */
  excludeProjectIds?: string[] | undefined;
}

export interface ReturnRepositoryPort {
  /** One return at a time per order, so two people cannot both return the last piece. False when taken. */
  lock(key: string): Promise<boolean>;
  unlock(key: string): Promise<void>;
  create(input: NewStockReturn): Promise<StockReturn>;
  find(id: string): Promise<StockReturn | null>;
  findByRequest(requestId: string): Promise<StockReturn | null>;
  /** The returns of one order that still stand. */
  ofOrder(kind: ReturnKind, orderId: string): Promise<StockReturn[]>;
  setReplacement(id: string, replacement: { id: string; number: string }): Promise<void>;
  /** Atomic DONE → CANCELLED; null when it was already cancelled. */
  claimCancel(id: string, byId: string, at: Date): Promise<StockReturn | null>;
  undoCancel(id: string): Promise<void>;
  list(f: ReturnFilter, page: { page: number; pageSize: number }): Promise<{ items: StockReturn[]; total: number }>;
  all(kind: ReturnKind): Promise<StockReturn[]>;
  /** Standing customer returns with something damaged, in [from, to). */
  withDamage(from?: Date, to?: Date): Promise<StockReturn[]>;
}
