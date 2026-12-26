import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';

/**
 * Goods coming back. CUSTOMER: unused material from a customer or project, against its sales order.
 * VENDOR: goods sent back to a vendor, against the purchase order.
 */
export const RETURN_KINDS = ['CUSTOMER', 'VENDOR'] as const;
export const returnKindSchema = z.enum(RETURN_KINDS);
export type ReturnKind = z.infer<typeof returnKindSchema>;

export const returnStatusSchema = z.enum(['DONE', 'CANCELLED']);
export type ReturnStatus = z.infer<typeof returnStatusSchema>;

const oid = z.string().regex(/^[a-f\d]{24}$/i);
const ref = z.string().min(1);
const person = z.object({ id: z.string(), name: z.string() });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** The filters shared by the receipt, delivery and return lists (with `search` from pagination). */
export const stockListFilters = {
  /** Customer or vendor. */
  partyId: z.string().optional(),
  projectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  variantId: z.string().optional(),
  from: day.optional(),
  to: day.optional(),
};

export const createReturnBodySchema = z.object({
  kind: returnKindSchema,
  /** The sales order (CUSTOMER) or purchase order (VENDOR). */
  orderId: ref,
  lines: z
    .array(
      z.object({
        variantId: ref,
        quantity: z.number().finite().positive().max(1_000_000),
        /** Customer returns only: part of `quantity` that is damaged and does not go back into stock. */
        damaged: z.number().finite().min(0).max(1_000_000).default(0),
        /** Where it goes (customer) or comes from (vendor). Not needed when all of it is damaged. */
        locationId: ref.nullable(),
      }),
    )
    .min(1)
    .max(200),
  reason: z.string().trim().max(500).nullable().default(null),
  /** Opens a new waiting delivery (customer) or receipt (vendor) on the same order. */
  expectReplacement: z.boolean().default(false),
  requestId: z.string().min(8).max(64).optional(),
});
export type CreateReturnBodyDto = z.infer<typeof createReturnBodySchema>;

export const stockReturnSchema = z.object({
  id: z.string(),
  number: z.string(),
  kind: returnKindSchema,
  status: returnStatusSchema,
  orderId: z.string(),
  orderNumber: z.string(),
  /** The customer or the vendor. */
  partyId: z.string().nullable(),
  partyName: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  lines: z.array(
    z.object({
      variantId: z.string(),
      code: z.string(),
      label: z.string(),
      unit: z.string().nullable(),
      quantity: z.number(),
      damaged: z.number(),
      location: z.string().nullable(),
    }),
  ),
  reason: z.string().nullable(),
  /** The waiting receipt or delivery opened for the replacement. */
  replacementNumber: z.string().nullable(),
  by: person.nullable(),
  at: z.string(),
  cancelledBy: person.nullable(),
  cancelledAt: z.string().nullable(),
});
export type StockReturnDto = z.infer<typeof stockReturnSchema>;

export const listReturnsQuerySchema = paginationQuerySchema.extend({
  kind: returnKindSchema.optional(),
  orderId: z.string().optional(),
  ...stockListFilters,
});
export type ListReturnsQueryDto = z.infer<typeof listReturnsQuerySchema>;
export const returnsPageSchema = paginatedSchema(stockReturnSchema);
export const returnParamsSchema = z.object({ returnId: oid });

/** The customers, vendors, projects and products that appear in returns, to filter by. */
export const returnFiltersQuerySchema = z.object({ kind: returnKindSchema });
const option = z.object({ id: z.string(), name: z.string() });
export const returnFiltersSchema = z.object({
  parties: z.array(option),
  projects: z.array(option),
  products: z.array(option),
});
export type ReturnFiltersDto = z.infer<typeof returnFiltersSchema>;

/** Orders something can be returned against, searched by order number, customer/vendor or project. */
export const returnOrdersQuerySchema = z.object({ kind: returnKindSchema, search: z.string().trim().max(80).optional() });
export type ReturnOrdersQueryDto = z.infer<typeof returnOrdersQuerySchema>;
export const returnOrderSchema = z.object({
  id: z.string(),
  number: z.string(),
  partyName: z.string(),
  projectName: z.string().nullable(),
});
export type ReturnOrderDto = z.infer<typeof returnOrderSchema>;

export const returnableQuerySchema = z.object({ kind: returnKindSchema, orderId: z.string().min(1) });
export type ReturnableQueryDto = z.infer<typeof returnableQuerySchema>;
export const returnableSchema = returnOrderSchema.extend({
  kind: returnKindSchema,
  lines: z.array(
    z.object({
      variantId: z.string(),
      code: z.string(),
      label: z.string(),
      unit: z.string().nullable(),
      /** Pieces in one pack, when the product comes in packs. */
      packSize: z.number().int().nullable().optional(),
      packName: z.string().nullable().optional(),
      /** Delivered to the customer, or received from the vendor. */
      shipped: z.number(),
      returned: z.number(),
      returnable: z.number(),
      /** Vendor returns: where free stock of it sits now. */
      racks: z.array(z.object({ locationId: z.string(), name: z.string(), free: z.number() })),
    }),
  ),
});
export type ReturnableDto = z.infer<typeof returnableSchema>;
