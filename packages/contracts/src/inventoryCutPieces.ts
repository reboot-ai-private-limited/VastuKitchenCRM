import { z } from 'zod';
import { roundFeet } from './cutSizes.js';
import { DAMAGE_REASONS } from './inventoryDamage.js';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/**
 * Cut pieces: what is left of a bar after cutting. Each piece is kept by itself with its own length
 * (in feet) and is never counted as a full unit of stock.
 */
export const CUT_PIECE_STATUSES = ['AVAILABLE', 'RESERVED', 'USED', 'SCRAPPED'] as const;
export const cutPieceStatusSchema = z.enum(CUT_PIECE_STATUSES);
export type CutPieceStatus = z.infer<typeof cutPieceStatusSchema>;
export const CUT_PIECE_STATUS_LABEL: Record<CutPieceStatus, string> = {
  AVAILABLE: 'Available',
  RESERVED: 'Set aside',
  USED: 'Used up',
  SCRAPPED: 'Removed',
};

/**
 * CUT: a bar on the shelf was cut (takes one out of stock). DELIVERY: left over from a bar that went
 * out on a delivery. ORDER: saved
 * automatically when a delivery of cut lengths was validated. LEFTOVER: a piece that was already lying around.
 */
export const CUT_PIECE_SOURCES = ['CUT', 'DELIVERY', 'LEFTOVER', 'ORDER', 'SPLIT'] as const;
export const cutPieceSourceSchema = z.enum(CUT_PIECE_SOURCES);
export type CutPieceSource = z.infer<typeof cutPieceSourceSchema>;

/** A length in feet. */
export const feetSchema = z
  .number()
  .finite()
  .positive()
  .max(1000)
  .transform(roundFeet)
  .refine((v) => v > 0, { message: 'Enter a length.' });

const ref = z.string().min(1);
const note = z.string().trim().max(300).nullable().default(null);

export const createCutPiecesBodySchema = z
  .object({
    source: z.enum(['CUT', 'DELIVERY', 'LEFTOVER']),
    variantId: ref,
    /** Where the pieces are kept. */
    locationId: ref,
    /** CUT only: where the bar is taken from. */
    barLocationId: ref.nullable().default(null),
    /** DELIVERY only. */
    deliveryId: ref.nullable().default(null),
    /** One entry per piece kept. */
    lengths: z.array(feetSchema).min(1).max(30),
    /** Sheets: the other side of each piece, in the same order. */
    widths: z.array(feetSchema).max(30).optional(),
    note,
  })
  .superRefine((v, ctx) => {
    if (v.source === 'CUT' && !v.barLocationId) {
      ctx.addIssue({ code: 'custom', path: ['barLocationId'], message: 'Pick where the bar is taken from.' });
    }
    if (v.source === 'DELIVERY' && !v.deliveryId) {
      ctx.addIssue({ code: 'custom', path: ['deliveryId'], message: 'Which delivery?' });
    }
  });
export type CreateCutPiecesBodyDto = z.infer<typeof createCutPiecesBodySchema>;

/** Cutting a piece: what was used up, and any further pieces to keep. The rest stays on this piece. */
export const recutPieceBodySchema = z
  .object({
    used: feetSchema.nullable().default(null),
    split: z.array(feetSchema).max(30).default([]),
    /** Sheets: the other sides. For a sheet, `split` is everything that is left; the first keeps this code. */
    usedWidth: feetSchema.nullable().optional(),
    splitWidths: z.array(feetSchema).max(30).optional(),
    note,
  })
  .refine((v) => v.used !== null || v.split.length > 0, { message: 'Enter a length.', path: ['used'] });
export type RecutPieceBodyDto = z.infer<typeof recutPieceBodySchema>;
/** A piece that was measured wrong or partly damaged. */
export const correctCutPieceBodySchema = z.object({ length: feetSchema, width: feetSchema.optional(), reason: z.string().trim().min(1, 'Say why').max(300) });
export type CorrectCutPieceBodyDto = z.infer<typeof correctCutPieceBodySchema>;
export const removeCutPieceBodySchema = z.object({
  reason: z.string().trim().min(1, 'Say why').max(300),
  /** Set when the piece is damaged: it is listed with the damaged goods. */
  damaged: z.enum(DAMAGE_REASONS).optional(),
});
export type RemoveCutPieceBodyDto = z.infer<typeof removeCutPieceBodySchema>;
export const moveCutPieceBodySchema = z.object({ locationId: ref });
export type MoveCutPieceBodyDto = z.infer<typeof moveCutPieceBodySchema>;

export const cutPieceSchema = z.object({
  id: z.string(),
  code: z.string(),
  productId: z.string(),
  variantId: z.string(),
  variantCode: z.string(),
  label: z.string(),
  /** What is left now, in feet. */
  length: z.number(),
  /** What it was when it was saved. */
  originalLength: z.number(),
  width: z.number().nullable(),
  originalWidth: z.number().nullable(),
  status: cutPieceStatusSchema,
  source: cutPieceSourceSchema,
  locationId: z.string(),
  location: z.string(),
  deliveryNumber: z.string().nullable(),
  orderNumber: z.string().nullable(),
  customerName: z.string().nullable(),
  projectName: z.string().nullable(),
  note: z.string().nullable(),
  /** What was done to it after it was saved, oldest first. */
  history: z.array(z.object({ at: z.string(), by: z.string(), text: z.string() })),
  by: z.object({ id: z.string(), name: z.string() }).nullable(),
  at: z.string(),
});
export type CutPieceDto = z.infer<typeof cutPieceSchema>;
export const cutPiecesPageSchema = paginatedSchema(cutPieceSchema);

export const listCutPiecesQuerySchema = paginationQuerySchema.extend({
  status: cutPieceStatusSchema.optional(),
  variantId: z.string().optional(),
  /** Only pieces at least this long. */
  minLength: z.coerce.number().positive().optional(),
});
export type ListCutPiecesQueryDto = z.infer<typeof listCutPiecesQuerySchema>;
export const cutPieceParamsSchema = z.object({ pieceId: z.string().regex(/^[a-f\d]{24}$/i) });

/** A size that can be cut, with where full bars of it are free. */
export const cuttableSizeSchema = z.object({
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  length: z.number(),
  width: z.number().nullable(),
  racks: z.array(z.object({ locationId: z.string(), name: z.string(), free: z.number() })),
});
export type CuttableSizeDto = z.infer<typeof cuttableSizeSchema>;

/** What selling `count` pieces of `length` feet would take, for the order screen. */
export const cutPlanQuerySchema = z.object({
  variantId: ref,
  length: z.coerce.number().positive().max(1000),
  width: z.coerce.number().positive().max(1000).optional(),
  count: z.coerce.number().int().min(1).max(10_000),
});
export type CutPlanQueryDto = z.infer<typeof cutPlanQuerySchema>;
export const cutPlanSchema = z.object({
  /** The size that gets cut: the nearest one long enough. */
  variantId: z.string(),
  label: z.string(),
  barLength: z.number(),
  barWidth: z.number().nullable(),
  salePrice: z.number().nullable(),
  fromPieces: z.number(),
  bars: z.number(),
  /** Full bars of that size not promised to anyone. */
  freeBars: z.number(),
});
export type CutPlanDto = z.infer<typeof cutPlanSchema>;
