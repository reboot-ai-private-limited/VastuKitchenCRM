import { z } from 'zod';

/**
 * A project's bill of quantities: the products it needs, from the Inventory catalog. It lives inside
 * the project's BOQ to-do (the master step flagged `boq`), not on a tab of its own.
 */

export const BOQ_GROUPS = ['MATERIAL', 'HARDWARE', 'APPLIANCE', 'STONE', 'OTHER'] as const;
export const boqGroupSchema = z.enum(BOQ_GROUPS);
export type BoqGroup = z.infer<typeof boqGroupSchema>;
export const BOQ_GROUP_LABEL: Record<BoqGroup, string> = {
  MATERIAL: 'Material',
  HARDWARE: 'Hardware',
  APPLIANCE: 'Appliance',
  STONE: 'Stone',
  OTHER: 'Other',
};

export const boqLineInputSchema = z
  .object({
    variantId: z.string().min(1),
    /** Feet per piece, for a product that can be cut. Left out keeps what the line had. */
    cutLength: z.number().finite().positive().max(1000).nullable().optional(),
    /** Sheets: the other side. Left out keeps what the line had. */
    cutWidth: z.number().finite().positive().max(1000).nullable().optional(),
    group: boqGroupSchema.default('MATERIAL'),
    quantity: z.number().finite().gt(0).max(1_000_000),
    /** Discount on the sale price, for the customer. */
    discountPercent: z.number().int().min(0).max(100).default(0),
    /** Part of the quantity given free. */
    freeQuantity: z.number().finite().min(0).max(1_000_000).default(0),
    note: z.string().trim().max(300).nullish().transform((v) => v || null),
  })
  .refine((l) => !l.cutLength || (Number.isInteger(l.quantity) && Number.isInteger(l.freeQuantity)), {
    message: 'Enter a whole number of pieces.',
    path: ['quantity'],
  })
  .refine((l) => l.freeQuantity <= l.quantity, {
    message: 'Free quantity is more than the quantity.',
    path: ['freeQuantity'],
  });
export type BoqLineInputDto = z.infer<typeof boqLineInputSchema>;

export const saveBoqBodySchema = z
  .object({ lines: z.array(boqLineInputSchema).max(300) })
  .superRefine((v, ctx) => {
    // Lines that do not say their length are matched to the saved ones later, and checked there.
    const ids = v.lines.filter((l) => l.cutLength !== undefined).map((l) => `${l.variantId}:${l.cutLength ?? ''}:${l.cutWidth ?? ''}`);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A product appears twice. Combine its quantity.' });
    }
  });
export type SaveBoqBodyDto = z.infer<typeof saveBoqBodySchema>;

/** Available: enough free stock. Partial: some. None: none (it may still be on order). */
export const BOQ_STATUSES = ['AVAILABLE', 'PARTIAL', 'NONE'] as const;
export type BoqStatus = (typeof BOQ_STATUSES)[number];
export const boqStatusOf = (quantity: number, free: number): BoqStatus =>
  free >= quantity ? 'AVAILABLE' : free > 0 ? 'PARTIAL' : 'NONE';

export const boqLineSchema = z.object({
  variantId: z.string(),
  productId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  group: boqGroupSchema,
  quantity: z.number(),
  /** Feet per piece; null for whole units. */
  cutLength: z.number().nullable(),
  /** Feet of one bar when the product can be cut; null when it cannot. */
  barLength: z.number().nullable(),
  /** Sheets only. */
  cutWidth: z.number().nullable(),
  barWidth: z.number().nullable(),
  /** Cut lengths only: full bars this line takes from stock, and pieces it gets from leftovers. */
  bars: z.number().nullable(),
  fromPieces: z.number().nullable(),
  discountPercent: z.number().int(),
  freeQuantity: z.number(),
  note: z.string().nullable(),
  onHand: z.number(),
  /** On hand minus what is promised to other orders. */
  free: z.number(),
  /** Confirmed purchase orders not yet received. */
  incoming: z.number(),
  status: z.enum(BOQ_STATUSES),
  /** What still has to be bought: quantity − free − incoming, never below zero. */
  shortfall: z.number(),
  vendorId: z.string().nullable(),
  vendorName: z.string().nullable(),
  salePrice: z.number().int().nullable(),
  costPrice: z.number().int().nullable(),
});
export type BoqLineDto = z.infer<typeof boqLineSchema>;

export const boqOrdersSchema = z.object({
  salesOrder: z.object({ id: z.string(), number: z.string(), status: z.string() }).nullable(),
  purchaseOrders: z.array(z.object({ id: z.string(), number: z.string(), status: z.string(), vendorName: z.string() })),
  createdAt: z.string(),
});
export type BoqOrdersDto = z.infer<typeof boqOrdersSchema>;

export const boqSchema = z.object({
  projectId: z.string(),
  lines: z.array(boqLineSchema),
  /** Ticked as done: the lines cannot change until the to-do is reopened. */
  locked: z.boolean(),
  canEdit: z.boolean(),
  /** May make the sales and purchase quotations. */
  canOrder: z.boolean(),
  orders: boqOrdersSchema.nullable(),
  /** Lines that need buying but whose product has no preferred vendor. */
  withoutVendor: z.array(z.string()),
});
export type BoqDto = z.infer<typeof boqSchema>;

export const boqProjectParamsSchema = z.object({ projectId: z.string().regex(/^[a-f\d]{24}$/i) });
export const boqCatalogQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(15),
});
