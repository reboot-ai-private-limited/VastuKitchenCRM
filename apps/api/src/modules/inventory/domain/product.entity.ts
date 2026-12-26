import { type MoveType, type CutType, type CutRule, type SizeUnit } from '@vastu/contracts';

/** "Box = 400": how many stock units one pack of a unit is. */
export interface ProductPack {
  unitId: string;
  size: number;
}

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
  packs?: ProductPack[] | undefined;
  thickness?: number | null | undefined;
  length?: number | null | undefined;
  /** Sheets only. */
  height?: number | null | undefined;
  sizeUnit?: SizeUnit | null | undefined;
  width?: number | null | undefined;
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
  canBeCut?: boolean | undefined;
  cutType?: CutType | undefined;
  /** Left out on products from before units decided cutting. */
  cutRule?: CutRule | undefined;
  priceUnitId?: string | null | undefined;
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
  canBeCut?: boolean | undefined;
  cutType?: CutType | undefined;
  /** Left out on products from before units decided cutting. */
  cutRule?: CutRule | undefined;
  priceUnitId?: string | null | undefined;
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
  /** The stock leaving was set aside for this move (a delivery): it uses up its reservation. */
  fromReserved?: boolean | undefined;
  requestId?: string | undefined;
}

export type MoveOutcome =
  | { ok: true; move: Move }
  | { ok: false; reason: 'INSUFFICIENT' | 'DUPLICATE' | 'RESERVED'; available?: number };

export interface QuantRow {
  variantId: string;
  locationId: string;
  qty: number;
  /** Part of `qty` promised to confirmed sales orders. */
  reserved: number;
}

export interface StockLevel {
  onHand: number;
  reserved: number;
}

export interface ProductRepositoryPort {
  create(input: NewProduct): Promise<ProductWrite>;
  update(id: string, patch: ProductPatch): Promise<ProductWrite>;
  find(id: string): Promise<Product | null>;
  findByIds(ids: string[]): Promise<Product[]>;
  findByVariantId(variantId: string): Promise<Product | null>;
  /** Is this uploaded picture a product's or a variant's picture? */
  imageInUse(publicId: string): Promise<boolean>;
  findByVariantIds(variantIds: string[]): Promise<Product[]>;
  list(
    f: ProductFilter,
    page: { page: number; pageSize: number },
  ): Promise<{ items: Product[]; total: number }>;
  /** Live variants by code, name or brand text, for pickers. */
  searchVariants(search: string | undefined, limit: number): Promise<Product[]>;
  /** Every non-archived product, for the low/out summary. */
  listLive(): Promise<Product[]>;
  colors(): Promise<string[]>;
  ofUnit(unitId: string): Promise<Product[]>;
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
  /** What came in and went out between two moments (moves between locations count as neither). */
  flows(variantIds: string[], from: Date, to: Date): Promise<Map<string, { in: number; out: number }>>;
  /** On hand and reserved per variant. */
  levels(variantIds: string[]): Promise<Map<string, StockLevel>>;
  /** Sets aside up to `quantity` of what is free, rack by rack; returns what it got. */
  reserve(variantId: string, quantity: number): Promise<{ locationId: string; quantity: number }[]>;
  /** Gives a reservation back. */
  release(variantId: string, locationId: string, quantity: number): Promise<void>;
  quants(variantIds: string[]): Promise<QuantRow[]>;
  /** Every variant with stock in one location. */
  quantsAt(locationId: string): Promise<QuantRow[]>;
  /** Every location holding anything. */
  allQuants(): Promise<QuantRow[]>;
  /** Every movement in `[from, to)`. */
  movesBetween(from: Date, to: Date): Promise<Move[]>;
  /**
   * Per variant: when it was last delivered or removed by hand, and when it first came in. Limited to
   * these locations when given.
   */
  usage(variantIds: string[], locationIds: string[] | null): Promise<Map<string, { lastUsed: Date | null; firstIn: Date | null }>>;
  listMoves(
    productId: string,
    page: { page: number; pageSize: number },
    /** Leave out moves between locations: they do not change the total. */
    opts?: { totalOnly?: boolean },
  ): Promise<{ items: Move[]; total: number }>;
}
