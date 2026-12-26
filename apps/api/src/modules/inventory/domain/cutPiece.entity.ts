import type { CutPieceSource, CutPieceStatus, DamageReason } from '@vastu/contracts';

export interface CutPiece {
  id: string;
  code: string;
  /** Pieces saved in one go share this. */
  batchId: string;
  productId: string;
  variantId: string;
  length: number;
  originalLength: number;
  /** Sheets only: the other side. */
  width?: number | null;
  originalWidth?: number | null;
  status: CutPieceStatus;
  source: CutPieceSource;
  locationId: string;
  barLocationId: string | null;
  deliveryId: string | null;
  deliveryNumber: string | null;
  orderId: string | null;
  orderNumber: string | null;
  customerName: string | null;
  projectId: string | null;
  note: string | null;
  /** While set aside: the delivery line it waits for, and how many pieces it will give it. */
  history?: { kind: 'CUT' | 'CORRECT' | 'MOVE' | 'REMOVE'; text: string; byId: string; at: Date }[];
  holdLineId?: string | null;
  /** Removed because it is damaged. */
  damaged?: { reason: DamageReason; note: string | null; byId: string; at: Date } | null;
  holdCuts?: number;
  byId: string;
  at: Date;
}

export type NewCutPiece = Omit<CutPiece, 'id' | 'code' | 'status' | 'length' | 'width'>;

export interface CutPieceFilter {
  status?: CutPieceStatus | undefined;
  variantId?: string | undefined;
  minLength?: number | undefined;
  /** Free text: piece, order or delivery number, customer, or one of these products. */
  match?: { text: string; variantIds: string[] } | undefined;
}

export interface CutPieceRepositoryPort {
  /** One writer at a time per key, so two people cannot both save the same leftover. False when taken. */
  lock(key: string): Promise<boolean>;
  unlock(key: string): Promise<void>;
  /** Gives each piece its `CP-0001` code. */
  createMany(pieces: NewCutPiece[]): Promise<CutPiece[]>;
  find(id: string): Promise<CutPiece | null>;
  list(f: CutPieceFilter, page: { page: number; pageSize: number }): Promise<{ items: CutPiece[]; total: number }>;
  ofOrder(orderId: string): Promise<CutPiece[]>;
  /** Pieces removed as damaged, marked in [from, to). */
  damagedBetween(from?: Date, to?: Date): Promise<CutPiece[]>;
  /** Damaged → available again; null when it is not damaged (any more). */
  restoreDamaged(id: string, history: NonNullable<CutPiece['history']>): Promise<CutPiece | null>;
  /** Available pieces of these sizes with every side at least this long. */
  availableFor(variantIds: string[], minLength: number): Promise<CutPiece[]>;
  /** AVAILABLE → RESERVED for a delivery line, only if the length is unchanged. */
  hold(id: string, expectedLength: number, lineId: string, cuts: number, expectedWidth?: number | null): Promise<boolean>;
  heldBy(lineIds: string[]): Promise<CutPiece[]>;
  /** RESERVED → AVAILABLE or USED. */
  settle(id: string, patch: { status: CutPieceStatus; length: number; width?: number | null }): Promise<void>;
  /** Changes an available piece only if it still has `expectedLength`; null otherwise. */
  change(
    id: string,
    expectedLength: number,
    patch: Partial<Pick<CutPiece, 'length' | 'width' | 'status' | 'locationId' | 'note' | 'history' | 'damaged'>>,
    expectedWidth?: number | null,
  ): Promise<CutPiece | null>;
}
