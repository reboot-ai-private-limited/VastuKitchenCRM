import type { BoxSize, CutPieceSource, CutPieceStatus, DamageReason, SizeUnit } from '@vastu/contracts';

export interface CutPiece {
  id: string;
  code: string;
  /** Pieces saved in one go share this. */
  batchId: string;
  productId: string;
  variantId: string;
  /** The size now, as typed. Pieces saved before units existed are in feet. */
  length: number;
  originalLength: number;
  width?: number | null;
  originalWidth?: number | null;
  height?: number | null;
  originalHeight?: number | null;
  unit?: SizeUnit;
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
  history?: { kind: 'CUT' | 'CORRECT' | 'MOVE' | 'REMOVE'; text: string; byId: string; at: Date }[];
  /** While set aside: the delivery line it waits for. */
  holdLineId?: string | null;
  /** Removed because it is damaged. */
  damaged?: { reason: DamageReason; note: string | null; byId: string; at: Date } | null;
  byId: string;
  at: Date;
}

export type NewCutPiece = Omit<CutPiece, 'id' | 'code' | 'status' | 'length' | 'width' | 'height'>;

export interface CutPieceFilter {
  status?: CutPieceStatus | undefined;
  variantId?: string | undefined;
  /** Free text: piece, order or delivery number, customer, or one of these products. */
  match?: { text: string; variantIds: string[] } | undefined;
}

/** The size of a piece as one value. */
export const sizeOfPiece = (p: Pick<CutPiece, 'length' | 'width' | 'height' | 'unit'>): BoxSize => ({
  length: p.length,
  width: p.width ?? null,
  height: p.height ?? null,
  unit: p.unit ?? 'ft',
});

export interface CutPieceRepositoryPort {
  /** Gives each piece its `CP-0001` code. */
  createMany(pieces: NewCutPiece[]): Promise<CutPiece[]>;
  find(id: string): Promise<CutPiece | null>;
  list(f: CutPieceFilter, page: { page: number; pageSize: number }): Promise<{ items: CutPiece[]; total: number }>;
  ofOrder(orderId: string): Promise<CutPiece[]>;
  /** Pieces removed as damaged, marked in [from, to). */
  damagedBetween(from?: Date, to?: Date): Promise<CutPiece[]>;
  /** Damaged → available again; null when it is not damaged (any more). */
  restoreDamaged(id: string, history: NonNullable<CutPiece['history']>): Promise<CutPiece | null>;
  /** AVAILABLE → RESERVED for a delivery line. False when someone else has it. */
  hold(id: string, lineId: string): Promise<boolean>;
  heldBy(lineIds: string[]): Promise<CutPiece[]>;
  /** RESERVED → AVAILABLE or USED. */
  settle(id: string, status: CutPieceStatus): Promise<void>;
  /** Changes an available piece only if it is still the size the caller saw; null otherwise. */
  change(
    id: string,
    expected: BoxSize,
    patch: Partial<Pick<CutPiece, 'length' | 'width' | 'height' | 'unit' | 'status' | 'locationId' | 'note' | 'history' | 'damaged'>>,
  ): Promise<CutPiece | null>;
}
