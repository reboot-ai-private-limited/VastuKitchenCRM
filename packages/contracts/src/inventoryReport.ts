import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

const id = z.string().min(1);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/* ── internal transfers: stock moved from one location to another ────────── */

export const createTransferBodySchema = z
  .object({
    fromLocationId: id,
    toLocationId: id,
    note: z.string().trim().max(500).nullish().transform((v) => v || null),
    lines: z
      .array(z.object({ variantId: id, quantity: z.number().finite().gt(0).max(1_000_000) }))
      .min(1, 'Add at least one product')
      .max(100),
    requestId: z.string().min(8).max(64).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.fromLocationId === v.toLocationId) {
      ctx.addIssue({ code: 'custom', path: ['toLocationId'], message: 'Pick two different locations.' });
    }
    const ids = v.lines.map((l) => l.variantId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A product appears twice. Combine its quantity.' });
    }
  });
export type CreateTransferBodyDto = z.infer<typeof createTransferBodySchema>;

export const transferSchema = z.object({
  id: z.string(),
  number: z.string(),
  from: z.string(),
  to: z.string(),
  note: z.string().nullable(),
  lines: z.array(z.object({ variantId: z.string(), code: z.string(), label: z.string(), unit: z.string().nullable(), quantity: z.number() })),
  by: z.object({ id: z.string(), name: z.string() }).nullable(),
  at: z.string(),
});
export type TransferDto = z.infer<typeof transferSchema>;
export const listTransfersQuerySchema = paginationQuerySchema;
export const transfersPageSchema = paginatedSchema(transferSchema);

/* ── stock report ─────────────────────────────────────────────────────────── */

/** The longest range a report may cover. */
export const MAX_REPORT_DAYS = 366;

export const STOCK_REPORT_SORTS = ['name', 'mostOut', 'mostIn'] as const;
export type StockReportSort = (typeof STOCK_REPORT_SORTS)[number];
/** `onlyIn`: stock came in and none went out in the period. `onlyOut` is the reverse. */
export const STOCK_REPORT_MOVEMENTS = ['all', 'onlyIn', 'onlyOut', 'damaged'] as const;
export type StockReportMovement = (typeof STOCK_REPORT_MOVEMENTS)[number];

export const stockReportQuerySchema = paginationQuerySchema.extend({
  /** First day (India time). Today when left out. */
  from: dateOnly.optional(),
  /** Last day, included. The same as `from` (one day) when left out. */
  to: dateOnly.optional(),
  /** Count draft quotations (purchase and sales) in incoming / outgoing / forecast. */
  includeDrafts: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** One product only (its own page). */
  productId: z.string().optional(),
  /** Only the products of this category. */
  categoryId: z.string().optional(),
  /** By name (the default), or by how much went out / came in during the period. */
  sort: z.enum(STOCK_REPORT_SORTS).optional(),
  movement: z.enum(STOCK_REPORT_MOVEMENTS).optional(),
});
export type StockReportQueryDto = z.input<typeof stockReportQuerySchema>;

export const stockRegisterQuerySchema = z.object({
  /** The month, as YYYY-MM (India time). */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month.'),
});

export const stockReportRowSchema = z.object({
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  minLevel: z.number(),
  /** At the start of the period. */
  opening: z.number(),
  /** Came in during the period (receipts, counts up, opening stock). */
  in: z.number(),
  /** Went out during the period (deliveries, counts down, removed by hand). */
  out: z.number(),
  /** Marked damaged in the period, in the warehouse or on a customer return. */
  damaged: z.number(),
  /** Cut pieces marked damaged in the period. */
  damagedPieces: z.number(),
  /** At the end of the period. */
  closing: z.number(),
  /** Right now. */
  onHand: z.number(),
  reserved: z.number(),
  /** On hand minus reserved: free to use. */
  free: z.number(),
  /** On order from vendors and not yet received. */
  incoming: z.number(),
  /** Promised to customers and not yet delivered. */
  outgoing: z.number(),
  /** On hand + incoming − outgoing. */
  forecast: z.number(),
  /** What to order to cover the minimum level and promised sales. */
  suggestedOrder: z.number(),
});
export type StockReportRowDto = z.infer<typeof stockReportRowSchema>;

export const stockReportSchema = z.object({
  range: z.object({ from: z.string(), to: z.string(), label: z.string() }),
  includeDrafts: z.boolean(),
  items: z.array(stockReportRowSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  totalPages: z.number(),
});
export type StockReportDto = z.infer<typeof stockReportSchema>;
