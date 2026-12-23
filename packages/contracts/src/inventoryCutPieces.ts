import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/**
 * Cut pieces: what is left of a bar after cutting. Each piece is kept by itself with its own length
 * (in feet) and is never counted as a full unit of stock.
 */
export const CUT_PIECE_STATUSES = ['AVAILABLE', 'RESERVED', 'USED', 'SCRAPPED', 'UNDONE'] as const;
export const cutPieceStatusSchema = z.enum(CUT_PIECE_STATUSES);
export type CutPieceStatus = z.infer<typeof cutPieceStatusSchema>;
export const CUT_PIECE_STATUS_LABEL: Record<CutPieceStatus, string> = {
  AVAILABLE: 'Available',
  RESERVED: 'Set aside',
  USED: 'Used up',
  SCRAPPED: 'Removed',
  UNDONE: 'Cut undone',
};

/**
 * CUT: a bar on the shelf was cut (takes one out of stock). DELIVERY: left over from a bar that went
 * out on a delivery. ORDER: saved
 * automatically when a delivery of cut lengths was validated. LEFTOVER: a piece that was already lying around.
 */
export const CUT_PIECE_SOURCES = ['CUT', 'DELIVERY', 'LEFTOVER', 'ORDER'] as const;
export const cutPieceSourceSchema = z.enum(CUT_PIECE_SOURCES);
export type CutPieceSource = z.infer<typeof cutPieceSourceSchema>;

/** A length in feet, to two decimals. */
export const feetSchema = z
  .number()
  .finite()
  .positive()
  .max(1000)
  .transform((v) => Math.round(v * 100) / 100)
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

export const useCutPieceBodySchema = z.object({ length: feetSchema, note });
export type UseCutPieceBodyDto = z.infer<typeof useCutPieceBodySchema>;
export const removeCutPieceBodySchema = z.object({ reason: z.string().trim().min(1, 'Say why').max(300) });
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
  status: cutPieceStatusSchema,
  source: cutPieceSourceSchema,
  locationId: z.string(),
  location: z.string(),
  deliveryNumber: z.string().nullable(),
  orderNumber: z.string().nullable(),
  customerName: z.string().nullable(),
  projectName: z.string().nullable(),
  note: z.string().nullable(),
  /** A cut from stock nobody has touched since: the bar can be put back. */
  canUndo: z.boolean(),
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
  racks: z.array(z.object({ locationId: z.string(), name: z.string(), free: z.number() })),
});
export type CuttableSizeDto = z.infer<typeof cuttableSizeSchema>;
