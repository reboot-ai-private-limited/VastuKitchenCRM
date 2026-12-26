import { unitChoiceSchema } from './units.js';
import { z } from 'zod';
import { CUT_TYPES, CUT_RULES, SIZE_UNITS } from './cutSizes.js';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';
import { imageInputSchema, imageSchema } from './uploads.js';

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const money = z.number().int().min(0).max(1_000_000_000);
const qty = z.number().finite().min(0).max(1_000_000);
const id = z.string().min(1);

/** A unique code per variant, kept upper-case: letters, digits and . _ / - only. */
export const variantCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._/-]{0,39}$/, 'Use letters, digits and . _ / - (up to 40)');

export const STOCK_LEVELS = ['OK', 'LOW', 'OUT'] as const;
export type InventoryLevel = (typeof STOCK_LEVELS)[number];
export const inventoryLevelOf = (onHand: number, minLevel: number): InventoryLevel =>
  onHand <= 0 ? 'OUT' : onHand <= minLevel ? 'LOW' : 'OK';

/* ── read shapes ──────────────────────────────────────────────────────────── */

export const variantSchema = z.object({
  id: z.string(),
  code: z.string(),
  brandId: z.string().nullable(),
  brandName: z.string().nullable(),
  size: z.string().nullable(),
  color: z.string().nullable(),
  dimension: z.string().nullable(),
  /** Millimetres. */
  thickness: z.number().nullable(),
  /** This kind's packs: how many stock units one of each is. */
  packs: z.array(z.object({ unitId: z.string(), name: z.string(), size: z.number() })),
  /** Stock units that the price is for: the size of the priced pack, else 1. */
  priceSize: z.number(),
  /** Size as typed, in `sizeUnit`. */
  length: z.number().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  sizeUnit: z.enum(SIZE_UNITS),
  /** The variant's own price; null means it uses the product's. */
  salePrice: z.number().int().nullable(),
  costPrice: z.number().int().nullable(),
  /** What it sells for: its own price, else the product's. */
  effectiveSalePrice: z.number().int().nullable(),
  image: imageSchema.nullable(),
  archived: z.boolean(),
  onHand: z.number(),
  /** Promised to confirmed sales orders that have not gone out yet. */
  reserved: z.number(),
  /** On hand minus reserved: what can still be promised. */
  free: z.number(),
});
export type VariantDto = z.infer<typeof variantSchema>;

export const productSchema = z.object({
  id: z.string(),
  name: z.string(),
  categoryId: z.string().nullable(),
  categoryName: z.string().nullable(),
  unitId: z.string().nullable(),
  unitName: z.string().nullable(),
  unitShort: z.string().nullable(),
  gstId: z.string().nullable(),
  gstPercent: z.number().nullable(),
  vendorId: z.string().nullable(),
  vendorName: z.string().nullable(),
  minLevel: z.number(),
  salePrice: z.number().int().nullable(),
  costPrice: z.number().int().nullable(),
  image: imageSchema.nullable(),
  archived: z.boolean(),
  /** Sold in cut lengths: leftovers are kept as cut pieces. */
  canBeCut: z.boolean(),
  cutType: z.enum(CUT_TYPES),
  cutRule: z.enum(CUT_RULES),
  /** What the product's unit says, for "follow unit". */
  unitCutType: z.enum(CUT_TYPES).nullable(),
  /** The pack prices are for; null when they are per stock unit. */
  priceUnitId: z.string().nullable(),
  /** Can be cut, but a size is not filled in: that size sells whole only. */
  sizeMissing: z.boolean(),
  variants: z.array(variantSchema),
  onHand: z.number(),
  level: z.enum(STOCK_LEVELS),
  updatedAt: z.string(),
});
export type ProductDto = z.infer<typeof productSchema>;

/* ── write shapes ─────────────────────────────────────────────────────────── */

export const variantInputSchema = z.object({
  /** Present when editing an existing variant. */
  id: id.optional(),
  /** Left out for a product with no kinds: the server makes one from the name. */
  code: variantCodeSchema.optional(),
  brandId: id.nullish().transform((v) => v ?? null),
  size: optText(60),
  color: optText(60),
  dimension: optText(60),
  /** Millimetres. Left out keeps the saved one. */
  thickness: z.number().finite().positive().max(1000).nullable().optional(),
  /** Left out keeps the saved packs. */
  packs: z.array(z.object({ unitId: z.string().min(1), size: z.number().positive().max(1_000_000) })).max(10).optional(),
  /** In `sizeUnit`. Left out keeps the saved size (older apps do not send it). */
  length: z.number().finite().positive().max(1_000_000).nullable().optional(),
  width: z.number().finite().positive().max(1_000_000).nullable().optional(),
  height: z.number().finite().positive().max(1_000_000).nullable().optional(),
  sizeUnit: z.enum(SIZE_UNITS).optional(),
  salePrice: money.nullish().transform((v) => v ?? null),
  costPrice: money.nullish().transform((v) => v ?? null),
  image: imageInputSchema.nullish().transform((v) => v ?? null),
  archived: z.boolean().optional(),
  /** Create only: counted in as the first move (needs `openingLocationId`). */
  openingQuantity: qty.default(0),
});
export type VariantInputDto = z.infer<typeof variantInputSchema>;

const productFields = {
  name: z.string().trim().min(1).max(160),
  categoryId: id.nullish().transform((v) => v ?? null),
  unitId: id,
  gstId: id.nullish().transform((v) => v ?? null),
  vendorId: id.nullish().transform((v) => v ?? null),
  minLevel: qty.default(0),
  salePrice: money.nullish().transform((v) => v ?? null),
  costPrice: money.nullish().transform((v) => v ?? null),
  image: imageInputSchema.nullish().transform((v) => v ?? null),
  canBeCut: z.boolean().optional(),
  cutType: z.enum(CUT_TYPES).optional(),
  priceUnitId: z.string().nullable().optional(),
  /** Wins over `canBeCut` and `cutType`. */
  cutRule: z.enum(CUT_RULES).optional(),
};

export const createProductBodySchema = z
  .object({
    ...productFields,
    variants: z.array(variantInputSchema).min(1).max(60),
    /** Where the opening quantities are put. */
    openingLocationId: id.nullish().transform((v) => v ?? null),
  })
  .superRefine((v, ctx) => {
    const codes = v.variants.map((x) => x.code).filter(Boolean);
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Two variants share a code.' });
    }
    if (v.variants.some((x) => x.openingQuantity > 0) && !v.openingLocationId) {
      ctx.addIssue({
        code: 'custom',
        path: ['openingLocationId'],
        message: 'Pick where the opening stock is kept.',
      });
    }
  });
export type CreateProductBodyDto = z.infer<typeof createProductBodySchema>;

/** Mark many products as sold in cut lengths, giving the full length (feet) of their sizes. */
export const markCuttableBodySchema = z.object({
  items: z
    .array(
      z.object({
        productId: id,
        cutType: z.enum(CUT_TYPES).optional(),
        lengths: z.array(z.object({ variantId: id, length: z.number().finite().gt(0).max(1000), width: z.number().finite().gt(0).max(1000).optional() })).min(1).max(60),
      }),
    )
    .min(1, 'Tick at least one product')
    .max(200),
});
export type MarkCuttableBodyDto = z.infer<typeof markCuttableBodySchema>;

export const unmarkCuttableBodySchema = z.object({ productIds: z.array(id).min(1, 'Tick at least one product').max(200) });
export type UnmarkCuttableBodyDto = z.infer<typeof unmarkCuttableBodySchema>;
export const unmarkCuttableResultSchema = z.object({
  unmarked: z.number(),
  /** Names of products left as they were: they still have cut pieces or unfinished cut orders. */
  skipped: z.array(z.string()),
});
export type UnmarkCuttableResultDto = z.infer<typeof unmarkCuttableResultSchema>;

export const updateProductBodySchema = z
  .object({
    ...productFields,
    archived: z.boolean(),
    /** Variants with an `id` are edited; without one they are added. Variants are never deleted: archive them. */
    variants: z
      .array(
        variantInputSchema
          .omit({ openingQuantity: true, image: true })
          // Left out keeps the saved picture; null removes it.
          .extend({ image: imageInputSchema.nullable().optional() }),
      )
      .min(1)
      .max(60),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });
export type UpdateProductBodyDto = z.infer<typeof updateProductBodySchema>;

export const listProductsQuerySchema = paginationQuerySchema.extend({
  categoryId: z.string().optional(),
  lowOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  includeArchived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Only products that can be cut and are missing a size. */
  sizeMissing: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ListProductsQueryDto = z.infer<typeof listProductsQuerySchema>;
export const productsPageSchema = paginatedSchema(productSchema);
export const productParamsSchema = z.object({ productId: z.string().regex(/^[a-f\d]{24}$/i) });

/** A signed ticket request for a product picture (the file goes straight to storage). */
export const productUploadTicketQuerySchema = z.object({});

/* ── stock: where it is, what happened ───────────────────────────────────── */

export const MOVE_TYPES = ['OPENING', 'COUNT', 'MANUAL_IN', 'MANUAL_OUT', 'RECEIPT', 'DELIVERY', 'TRANSFER', 'CUT', 'CUSTOMER_RETURN', 'VENDOR_RETURN', 'DAMAGE'] as const;
export const moveTypeSchema = z.enum(MOVE_TYPES);
export type MoveType = z.infer<typeof moveTypeSchema>;

export const MOVE_LABEL: Record<MoveType, string> = {
  OPENING: 'Opening stock',
  COUNT: 'Stock count',
  MANUAL_IN: 'Added by hand',
  MANUAL_OUT: 'Removed by hand',
  RECEIPT: 'Received from vendor',
  DELIVERY: 'Delivered to customer',
  TRANSFER: 'Moved between locations',
  CUT: 'Bar cut into pieces',
  CUSTOMER_RETURN: 'Returned by customer',
  VENDOR_RETURN: 'Returned to vendor',
  DAMAGE: 'Damaged',
};

export const stockMoveSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.string(),
  variantCode: z.string().nullable(),
  type: moveTypeSchema,
  /** Always positive: how much moved. */
  quantity: z.number(),
  /** Where it left and where it arrived; null is outside the warehouse (vendor, customer, a count correction). */
  fromLocation: z.string().nullable(),
  toLocation: z.string().nullable(),
  /** The variant's total on hand once this happened. */
  balanceAfter: z.number(),
  note: z.string().nullable(),
  by: z.object({ id: z.string(), name: z.string() }).nullable(),
  at: z.string(),
});
export type StockMoveDto = z.infer<typeof stockMoveSchema>;
export const stockMovesPageSchema = paginatedSchema(stockMoveSchema);

export const stockAtLocationSchema = z.object({
  variantId: z.string(),
  variantCode: z.string(),
  locationId: z.string(),
  location: z.string(),
  quantity: z.number(),
});
export type StockAtLocationDto = z.infer<typeof stockAtLocationSchema>;

/** A recount: what is really on the shelf now. The difference is recorded, with who and why. */
export const countStockBodySchema = z.object({
  variantId: id,
  locationId: id,
  counted: qty,
  note: z.string().trim().min(1, 'Say why').max(300),
  requestId: z.string().min(8).max(64).optional(),
});
export type CountStockBodyDto = z.infer<typeof countStockBodySchema>;

/** A product or variant to pick (BOQ, quotation, orders): one line per variant. */
export const catalogVariantSchema = z.object({
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  /** Prices below are per this many pieces (a pack), when set. */
  per: z.number().optional(),
  perName: z.string().nullable().optional(),
  /** Other units a quantity can be typed in. */
  choices: z.array(unitChoiceSchema).optional(),
  unit: z.string().nullable(),
  gstPercent: z.number().nullable(),
  salePrice: z.number().int().nullable(),
  /** Feet of one bar, when the product can be cut. */
  barLength: z.number().nullable().optional(),
  barWidth: z.number().nullable().optional(),
  onHand: z.number(),
  free: z.number(),
  costPrice: z.number().int().nullable(),
  image: imageSchema.nullable(),
  /** Free stock in the location asked for; null when no location was asked for. */
  atLocation: z.number().nullable().optional(),
});
export type CatalogVariantDto = z.infer<typeof catalogVariantSchema>;
/** The Settings switches the Inventory screens follow (whether "New quotation" is offered). */
export const inventoryOptionsSchema = z.object({
  allowStandalonePurchase: z.boolean(),
  allowStandaloneSales: z.boolean(),
  /** Colours already in use, to suggest while typing. */
  colors: z.array(z.string()),
});
export type InventoryOptionsDto = z.infer<typeof inventoryOptionsSchema>;
export const catalogVariantQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Only products with free stock here (the "From" of a move). */
  locationId: z.string().min(1).optional(),
});
