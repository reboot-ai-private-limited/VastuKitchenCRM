import { z } from 'zod';
import { boxSizeSchema } from './boxSize.js';
import { DAMAGE_REASONS } from './inventoryDamage.js';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/**
 * Cut pieces: what is left after cutting. Each piece is kept by itself with the size staff typed,
 * and is never counted as a full unit of stock.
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
    pieces: z.array(boxSizeSchema).min(1).max(30),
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

/** Cutting a piece: every piece left of it, or nothing. The first one keeps this code. */
export const recutPieceBodySchema = z
  .object({
    left: z.array(boxSizeSchema).max(30).default([]),
    nothingLeft: z.boolean().default(false),
    note,
  })
  .refine((v) => v.nothingLeft !== v.left.length > 0, { message: 'Enter what is left, or tick nothing left.', path: ['left'] });
export type RecutPieceBodyDto = z.infer<typeof recutPieceBodySchema>;
/** A piece that was measured wrong or partly damaged. */
export const correctCutPieceBodySchema = z.object({ size: boxSizeSchema, reason: z.string().trim().min(1, 'Say why').max(300) });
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
  /** The product's unit; it decides how a size is typed. */
  unit: z.string().nullable(),
  /** Its size now. */
  size: boxSizeSchema,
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
});
export type ListCutPiecesQueryDto = z.infer<typeof listCutPiecesQuerySchema>;
/** Where one product is kept, to pick what is cut. No money in it, so warehouse staff may read it. */
export const cutRacksQuerySchema = z.object({ variantId: z.string().regex(/^[a-f\d]{24}$/i) });
export const cutRackSchema = z.object({ locationId: z.string(), location: z.string(), quantity: z.number() });
export type CutRackDto = z.infer<typeof cutRackSchema>;

export const cutPieceParamsSchema = z.object({ pieceId: z.string().regex(/^[a-f\d]{24}$/i) });
