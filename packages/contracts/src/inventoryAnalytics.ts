import { z } from 'zod';

/* ── rack view: what is in which location, warehouse by warehouse ────────── */

export const rackItemSchema = z.object({
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  image: z.string().nullable(),
  quantity: z.number(),
  reserved: z.number(),
});
export type RackItemDto = z.infer<typeof rackItemSchema>;

export const rackLocationSchema = z.object({
  id: z.string(),
  /** The location it sits inside; null when it is directly in its warehouse. */
  parentId: z.string().nullable(),
  name: z.string(),
  /** `MAIN/Stock/Rack 1`. */
  path: z.string(),
  quality: z.boolean(),
  archived: z.boolean(),
  /** Stock held in this location itself, not in the ones inside it. */
  items: z.array(rackItemSchema),
});
export type RackLocationDto = z.infer<typeof rackLocationSchema>;

export const rackBoardSchema = z.object({
  warehouses: z.array(z.object({ id: z.string(), name: z.string(), locations: z.array(rackLocationSchema) })),
});
export type RackBoardDto = z.infer<typeof rackBoardSchema>;

/* ── stock analytics ─────────────────────────────────────────────────────── */

export const ANALYTICS_DAYS = [30, 90, 180] as const;
export const AGE_BUCKETS = ['0-30', '31-60', '61-90', '90+'] as const;

export const stockAnalyticsQuerySchema = z.object({
  warehouseId: z.string().optional(),
  categoryId: z.string().optional(),
  /** How far back "movement" and "top movers" look. */
  days: z.coerce.number().pipe(z.union([z.literal(30), z.literal(90), z.literal(180)])).default(90),
});
export type StockAnalyticsQueryDto = z.input<typeof stockAnalyticsQuerySchema>;

/** Every `value` is rupees at today's cost price, and null for people who may not see money. */
const value = z.number().nullable();
const group = z.object({ id: z.string().nullable(), name: z.string(), items: z.number(), value });
const itemRef = { productId: z.string(), variantId: z.string(), code: z.string(), label: z.string() };

export const stockAnalyticsSchema = z.object({
  money: z.boolean(),
  totals: z.object({ value, inStock: z.number(), low: z.number(), out: z.number(), old: z.number(), oldValue: value, noCost: z.number() }),
  byWarehouse: z.array(group),
  byCategory: z.array(group),
  health: z.object({
    ok: z.number(),
    low: z.number(),
    out: z.number(),
    toOrder: z.array(z.object({ productId: z.string(), name: z.string(), unit: z.string().nullable(), onHand: z.number(), minLevel: z.number(), level: z.enum(['LOW', 'OUT']) })),
  }),
  /** `in` and `out` are rupees when `money`, else the number of movements. */
  movement: z.object({ by: z.enum(['week', 'month']), periods: z.array(z.object({ start: z.string(), label: z.string(), in: z.number(), out: z.number() })) }),
  topMoving: z.array(z.object({ ...itemRef, times: z.number() })),
  ageing: z.object({
    buckets: z.array(z.object({ key: z.enum(AGE_BUCKETS), items: z.number(), value })),
    /** Oldest first. */
    items: z.array(z.object({ ...itemRef, unit: z.string().nullable(), onHand: z.number(), days: z.number(), neverUsed: z.boolean(), value })),
  }),
  noCostItems: z.array(z.object(itemRef)),
});
export type StockAnalyticsDto = z.infer<typeof stockAnalyticsSchema>;
