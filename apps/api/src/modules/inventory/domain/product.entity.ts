import type { MoveType } from '@vastu/contracts';

export interface ImageRef {
  publicId: string;
  width: number | null;
  height: number | null;
  bytes: number | null;
}

export interface Variant {
  id: string;
  code: string;
  brandId: string | null;
  size: string | null;
  color: string | null;
  dimension: string | null;
  salePrice: number | null;
  costPrice: number | null;
  image: ImageRef | null;
  archived: boolean;
}

export interface Product {
  id: string;
  name: string;
  categoryId: string | null;
  unitId: string | null;
  gstId: string | null;
  vendorId: string | null;
  minLevel: number;
  salePrice: number | null;
  costPrice: number | null;
  image: ImageRef | null;
  archived: boolean;
  variants: Variant[];
  updatedAt: Date;
}

/** `image` left out on an edit keeps the saved picture; null removes it. */
export type NewVariant = Omit<Variant, 'id' | 'archived' | 'image'> & {
  archived?: boolean;
  id?: string;
  image?: ImageRef | null;
};
export interface NewProduct {
  name: string;
  categoryId: string | null;
  unitId: string | null;
  gstId: string | null;
  vendorId: string | null;
  minLevel: number;
  salePrice: number | null;
  costPrice: number | null;
  image: ImageRef | null;
  variants: NewVariant[];
}
export interface ProductPatch extends Partial<Omit<NewProduct, 'variants'>> {
  archived?: boolean;
  variants?: NewVariant[];
}

export type ProductWrite =
  | { ok: true; product: Product }
  | { ok: false; reason: 'DUPLICATE_CODE' | 'NOT_FOUND'; code?: string };

export interface ProductFilter {
  search?: string | undefined;
  categoryId?: string | undefined;
  includeArchived: boolean;
  /** Restrict to these product ids (used for the low-stock filter). */
  ids?: string[] | undefined;
}

export interface Move {
  id: string;
  productId: string;
  variantId: string;
  type: MoveType;
  qty: number;
  fromLocationId: string | null;
  toLocationId: string | null;
  balanceAfter: number;
  note: string | null;
  byId: string | null;
  at: Date;
}

export interface MoveInput {
  productId: string;
  variantId: string;
  type: MoveType;
  qty: number;
  /** null = outside the warehouse (vendor, customer, a count correction). */
  fromLocationId: string | null;
  toLocationId: string | null;
  note: string | null;
  byId: string | null;
  at: Date;
  requestId?: string | undefined;
}

export type MoveOutcome =
  | { ok: true; move: Move }
  | { ok: false; reason: 'INSUFFICIENT' | 'DUPLICATE'; available?: number };

export interface QuantRow {
  variantId: string;
  locationId: string;
  qty: number;
}

export interface ProductRepositoryPort {
  create(input: NewProduct): Promise<ProductWrite>;
  update(id: string, patch: ProductPatch): Promise<ProductWrite>;
  find(id: string): Promise<Product | null>;
  findByIds(ids: string[]): Promise<Product[]>;
  findByVariantId(variantId: string): Promise<Product | null>;
  findByVariantIds(variantIds: string[]): Promise<Product[]>;
  list(
    f: ProductFilter,
    page: { page: number; pageSize: number },
  ): Promise<{ items: Product[]; total: number }>;
  /** Live variants by code, name or brand text, for pickers. */
  searchVariants(search: string | undefined, limit: number): Promise<Product[]>;
  /** Every non-archived product, for the low/out summary. */
  listLive(): Promise<Product[]>;
}

export interface StockEnginePort {
  /** Moves stock atomically (guarded: never below zero) and writes the ledger line. */
  applyMove(input: MoveInput): Promise<MoveOutcome>;
  /** Sets one location's quantity to a counted value and records the difference. */
  count(
    input: Omit<MoveInput, 'type' | 'qty' | 'fromLocationId' | 'toLocationId'> & {
      locationId: string;
      counted: number;
    },
  ): Promise<MoveOutcome | { ok: true; move: null }>;
  onHand(variantIds: string[]): Promise<Map<string, number>>;
  quants(variantIds: string[]): Promise<QuantRow[]>;
  listMoves(
    productId: string,
    page: { page: number; pageSize: number },
  ): Promise<{ items: Move[]; total: number }>;
}
