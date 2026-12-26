import { z } from 'zod';
import { boxSizeSchema } from './boxSize.js';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';
import { imageInputSchema } from './uploads.js';

/** Stock written off because it is damaged. It leaves stock at once; there is no repair step. */
export const DAMAGE_REASONS = ['BROKEN', 'SCRATCHED', 'WATER', 'WRONG_CUT', 'OTHER'] as const;
export type DamageReason = (typeof DAMAGE_REASONS)[number];
export const DAMAGE_REASON_LABELS: Record<DamageReason, string> = {
  BROKEN: 'Broken',
  SCRATCHED: 'Scratched',
  WATER: 'Water damage',
  WRONG_CUT: 'Wrong cut',
  OTHER: 'Other',
};

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const createDamageBodySchema = z.object({
  variantId: z.string().min(1),
  locationId: z.string().min(1),
  quantity: z.number().finite().positive().max(1_000_000),
  reason: z.enum(DAMAGE_REASONS),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  photo: imageInputSchema.nullish().transform((v) => v ?? null),
  requestId: z.string().min(8).max(64).optional(),
});
export type CreateDamageBodyDto = z.input<typeof createDamageBodySchema>;

export const listDamagesQuerySchema = paginationQuerySchema.extend({
  /** First and last day (India time), both included. All time when left out. */
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  productId: z.string().optional(),
});
export type ListDamagesQueryDto = z.input<typeof listDamagesQuerySchema>;
export const damageParamsSchema = z.object({ damageId: z.string().regex(/^[a-f\d]{24}$/i) });

export const damageSchema = z.object({
  id: z.string(),
  /** Marked in the warehouse, came back damaged on a customer return, or a damaged cut piece. */
  source: z.enum(['WAREHOUSE', 'CUSTOMER_RETURN', 'CUT_PIECE']),
  /** Cut pieces only: which one, and its size. */
  piece: z.object({ code: z.string(), size: boxSizeSchema }).nullable(),
  at: z.string(),
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
  /** The picked reason, or what was typed on the return. */
  reason: z.string().nullable(),
  note: z.string().nullable(),
  location: z.string().nullable(),
  returnNumber: z.string().nullable(),
  photo: z.object({ url: z.string(), thumbUrl: z.string() }).nullable(),
  by: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** At cost price; null when there is no cost price or the viewer may not see it. */
  value: z.number().nullable(),
});
export type DamageDto = z.infer<typeof damageSchema>;
export const damagesPageSchema = paginatedSchema(damageSchema).extend({
  /** Full units; cut pieces are counted apart. */
  totalQuantity: z.number(),
  totalPieces: z.number(),
  totalValue: z.number().nullable(),
});
export type DamagesPageDto = z.infer<typeof damagesPageSchema>;
