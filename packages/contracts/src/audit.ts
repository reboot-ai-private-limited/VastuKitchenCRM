import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/** One line of the append-only audit trail: who did what to which record, and when. */
export const auditEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.object({ id: z.string(), name: z.string(), role: z.string() }).nullable(),
  /** e.g. `purchase_order.confirm`, `master.create`. */
  action: z.string(),
  /** The kind of record: `purchase_order`, `product`, `warehouse` … */
  entity: z.string(),
  entityId: z.string().nullable(),
  /** A readable name for the record at the time (`PO/2026/0001`, `Hettich hinge`). */
  entityLabel: z.string().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  requestId: z.string().nullable(),
});
export type AuditEntryDto = z.infer<typeof auditEntrySchema>;

/** Audit lines that need attention: damaged goods and recounts. */
export const RECOUNT_ACTIONS = ['stock.count', 'stock.manual_adjust'];
export const DAMAGE_ACTIONS = ['damage.create', 'damage.undo', 'cut_piece.damage', 'cut_piece.damage_undo'];
/** A return counts only when some of it was damaged. */
export const RETURN_ACTIONS = ['stock_return.create', 'stock_return.cancel'];

export function auditPriority(e: { action: string; after?: unknown }): 'DAMAGE' | 'RECOUNT' | null {
  if (RECOUNT_ACTIONS.includes(e.action)) return 'RECOUNT';
  if (DAMAGE_ACTIONS.includes(e.action)) return 'DAMAGE';
  if (!RETURN_ACTIONS.includes(e.action)) return null;
  const lines = (e.after as { lines?: { damaged?: number }[] } | null)?.lines;
  return lines?.some((l) => (l.damaged ?? 0) > 0) ? 'DAMAGE' : null;
}

export const listAuditQuerySchema = paginationQuerySchema.extend({
  actorId: z.string().optional(),
  entity: z.string().optional(),
  entityId: z.string().optional(),
  action: z.string().optional(),
  /** Only damaged goods and recounts. */
  priority: z.enum(['true']).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type ListAuditQueryDto = z.infer<typeof listAuditQuerySchema>;
export const auditPageSchema = paginatedSchema(auditEntrySchema);
