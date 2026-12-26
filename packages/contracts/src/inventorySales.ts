import { unitChoiceSchema } from './units.js';
import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';
import { boxSizeSchema } from './boxSize.js';
import { stockListFilters } from './inventoryReturns.js';
import { orderChargeSchema, orderChargesInputSchema, orderSourceSchema } from './inventoryPurchase.js';

const id = z.string().min(1);
const qty = z.number().finite().gt(0).max(1_000_000);
const money = z.number().int().min(0).max(1_000_000_000);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Quotation: editable, nothing promised. Confirmed: stock is reserved and a delivery is made. */
export const SO_STATUSES = ['QUOTATION', 'CONFIRMED', 'PARTLY_DELIVERED', 'DELIVERED', 'CLOSED_SHORT', 'CANCELLED'] as const;
export const soStatusSchema = z.enum(SO_STATUSES);
export type SoStatus = z.infer<typeof soStatusSchema>;
export const SO_STATUS_LABEL: Record<SoStatus, string> = {
  QUOTATION: 'Quotation',
  CONFIRMED: 'Confirmed',
  PARTLY_DELIVERED: 'Partly delivered',
  DELIVERED: 'Delivered',
  CLOSED_SHORT: 'Partly delivered · closed',
  CANCELLED: 'Cancelled',
};

/**
 * A sales line: `quantity` goes out; `freeQuantity` of it is given free (not charged). The rest is
 * charged at the price less the line discount, then GST. Whole rupees, rounded per line.
 */
export const salesLineTotals = (
  quantity: number,
  freeQuantity: number,
  unitPrice: number,
  discountPercent: number,
  gstPercent: number,
  /** Pieces the price is for: the box size for something priced per box. */
  per = 1,
) => {
  const chargeable = Math.max(0, quantity - freeQuantity);
  const gross = Math.round((chargeable * unitPrice) / per);
  const discount = Math.round((gross * discountPercent) / 100);
  const amount = gross - discount;
  const tax = Math.round((amount * gstPercent) / 100);
  return { gross, discount, amount, tax, total: amount + tax };
};

export const soLineInputSchema = z
  .object({
    variantId: id,
    quantity: qty,
    freeQuantity: z.number().finite().min(0).max(1_000_000).default(0),
    unitPrice: money,
    discountPercent: z.number().int().min(0).max(100).default(0),
    gstPercent: z.number().int().min(0).max(100).nullish(),
    /** Cut to this size: `quantity` then counts pieces. Left out keeps what the line had. */
    cutTo: boxSizeSchema.nullable().optional(),
    /** Cut lines: whole units to set aside for it, when staff know. Left out keeps what the line had. */
    cutUnits: z.number().int().min(0).max(100_000).nullable().optional(),
    /** The unit `quantity` was typed in; it is already converted. Left out keeps what the line had. */
    entry: unitChoiceSchema.nullable().optional(),
  })
  .refine((l) => !l.cutTo || Number.isInteger(l.quantity), { message: 'Enter a whole number of pieces.', path: ['quantity'] })
  .refine((l) => l.freeQuantity <= l.quantity, { message: 'Free quantity is more than the quantity.', path: ['freeQuantity'] });
export type SoLineInputDto = z.infer<typeof soLineInputSchema>;

export const soCustomerInputSchema = z.object({
  /** The customer record, when picked from Customers. */
  id: z.string().nullish().transform((v) => v ?? null),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(20).nullish().transform((v) => v || null),
  address: z.string().trim().max(300).nullish().transform((v) => v || null),
});

const soFields = {
  customer: soCustomerInputSchema,
  /** The project this order is for, when it came from one. */
  projectId: z.string().nullish().transform((v) => v ?? null),
  deliveryDate: dateOnly.nullish().transform((v) => v ?? null),
  note: z.string().trim().max(1000).nullish().transform((v) => v || null),
  lines: z.array(soLineInputSchema).min(1, 'Add at least one line').max(200),
  /** Installation, delivery and the like. Left out on an edit: they stay as they are. */
  charges: orderChargesInputSchema.optional(),
};
// A product may appear on more than one line (for example a second line at price 0 for what is given free).
export const createSoBodySchema = z.object(soFields);
export type CreateSoBodyDto = z.infer<typeof createSoBodySchema>;
export const updateSoBodySchema = z.object(soFields).partial();
export type UpdateSoBodyDto = z.infer<typeof updateSoBodySchema>;

export const soLineSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
  freeQuantity: z.number(),
  deliveredQuantity: z.number(),
  /** Stock units that `unitPrice` is for (a box), else 1. Quantities are always in stock units. */
  per: z.number(),
  perName: z.string().nullable(),
  choices: z.array(unitChoiceSchema),
  /** The unit the quantity was typed in, when not the stock unit. */
  entry: unitChoiceSchema.nullable(),
  unitPrice: z.number().int(),
  discountPercent: z.number().int(),
  gstPercent: z.number().int(),
  /** The size wanted when it is cut; `quantity` then counts pieces. */
  cutTo: boxSizeSchema.nullable(),
  /** Whole units set aside for a cut line. */
  cutUnits: z.number().nullable(),
  amount: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
  /** What is on hand and free to promise right now (for quotations). */
  free: z.number(),
});
export type SoLineDto = z.infer<typeof soLineSchema>;

export const deliveryStatusSchema = z.enum(['READY', 'DONE', 'CANCELLED']);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;
/** READY: everything is set aside. PARTIAL: some is. WAITING: none yet (stock is on its way, or missing). */
export const deliveryAvailabilitySchema = z.enum(['READY', 'PARTIAL', 'WAITING']);
export type DeliveryAvailability = z.infer<typeof deliveryAvailabilitySchema>;

export const deliveryLineSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  expected: z.number(),
  /** Set aside for this delivery and the most it can ship now. */
  reserved: z.number(),
  delivered: z.number(),
  /** The size wanted, when the line is cut. */
  cutTo: boxSizeSchema.nullable(),
  /** Cut lines: whole units set aside now (`reserved` then counts pieces that may go). */
  unitsAside: z.number().nullable(),
  /** Cut pieces already set aside for this line. */
  pieces: z.array(z.object({ id: z.string(), code: z.string(), size: boxSizeSchema, location: z.string() })),
  /** On the whole order: how many of this product were ordered, and how many have gone out so far. */
  orderedTotal: z.number(),
  deliveredSoFar: z.number(),
  /** Where the reserved stock sits. */
  from: z.array(z.object({ location: z.string(), quantity: z.number() })),
});
export type DeliveryLineDto = z.infer<typeof deliveryLineSchema>;

export const deliverySchema = z.object({
  id: z.string(),
  number: z.string(),
  status: deliveryStatusSchema,
  availability: deliveryAvailabilitySchema,
  salesOrderId: z.string(),
  salesOrderNumber: z.string(),
  customerName: z.string().nullable(),
  lines: z.array(deliveryLineSchema),
  doneAt: z.string().nullable(),
  doneBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  /** Still to send, and the project has not reached Dispatch: sending needs a reason. */
  beforeDispatch: z.boolean().optional(),
  /** It went out before the project reached Dispatch. */
  early: z.object({ by: z.string(), at: z.string(), reason: z.string() }).nullable().optional(),
});
export type DeliveryDto = z.infer<typeof deliverySchema>;

export const salesOrderSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: soStatusSchema,
  customer: z.object({ id: z.string().nullable(), name: z.string(), phone: z.string().nullable(), address: z.string().nullable() }),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  source: orderSourceSchema,
  deliveryDate: z.string().nullable(),
  note: z.string().nullable(),
  lines: z.array(soLineSchema),
  charges: z.array(orderChargeSchema),
  /** Products only, before discount and GST. */
  subtotal: z.number().int(),
  discountAmount: z.number().int(),
  /** Charges, before GST. */
  chargesAmount: z.number().int(),
  /** GST on products and charges. */
  taxAmount: z.number().int(),
  total: z.number().int(),
  /** What actually went out, in proportion to each line (free and discount follow the line). */
  deliveredSubtotal: z.number().int(),
  deliveredDiscountAmount: z.number().int(),
  /** Charges count in full once anything has gone out. */
  deliveredChargesAmount: z.number().int(),
  deliveredTaxAmount: z.number().int(),
  deliveredTotal: z.number().int(),
  deliveries: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      status: deliveryStatusSchema,
      availability: deliveryAvailabilitySchema,
      early: z.object({ by: z.string(), at: z.string(), reason: z.string() }).nullable().optional(),
    }),
  ),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  confirmedAt: z.string().nullable(),
});
export type SalesOrderDto = z.infer<typeof salesOrderSchema>;

export const listSoQuerySchema = paginationQuerySchema.extend({
  status: soStatusSchema.optional(),
  projectId: z.string().optional(),
  source: orderSourceSchema.optional(),
});
export type ListSoQueryDto = z.infer<typeof listSoQuerySchema>;
export const soPageSchema = paginatedSchema(salesOrderSchema);
export const soParamsSchema = z.object({ soId: z.string().regex(/^[a-f\d]{24}$/i) });

export const listDeliveriesQuerySchema = paginationQuerySchema.extend({
  status: deliveryStatusSchema.optional(),
  /** `projectId`: only the deliveries of the orders made for that project. */
  ...stockListFilters,
});
export type ListDeliveriesQueryDto = z.infer<typeof listDeliveriesQuerySchema>;
export const deliveriesPageSchema = paginatedSchema(deliverySchema);
export const deliveryParamsSchema = z.object({ deliveryId: z.string().regex(/^[a-f\d]{24}$/i) });

/** What actually went out. Never more than was set aside; the rest becomes a backorder delivery. */
export const validateDeliveryBodySchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: id,
        quantity: z.number().finite().min(0).max(1_000_000),
        /** Cut lines: how many whole units were cut. */
        used: z.number().int().min(0).max(10_000).optional(),
        /** Cut lines: leftover pieces that were cut. */
        pieceIds: z.array(id).max(30).optional(),
        /** Cut lines: every piece left over, or `nothingLeft`. */
        leftovers: z.array(boxSizeSchema.extend({ locationId: id })).max(60).optional(),
        nothingLeft: z.boolean().optional(),
      }),
    )
    .min(1),
  requestId: z.string().min(8).max(64).optional(),
  /** Why it goes before the project reaches Dispatch. */
  earlyReason: z.string().trim().min(3).max(300).optional(),
});
export type ValidateDeliveryBodyDto = z.infer<typeof validateDeliveryBodySchema>;

/** A project's orders and how much of each has reached the customer. No prices: any to-do may show it. */
export const projectOrderStatusSchema = z.object({
  orders: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      status: soStatusSchema,
      lines: z.array(
        z.object({
          label: z.string(),
          unit: z.string().nullable(),
          ordered: z.number(),
          delivered: z.number(),
          /** Set aside and waiting to go. */
          ready: z.number(),
        }),
      ),
      early: z.array(z.object({ deliveryNumber: z.string(), by: z.string(), at: z.string(), reason: z.string() })),
    }),
  ),
  /** Something ordered has not reached the customer yet. */
  outstanding: z.boolean(),
});
export type ProjectOrderStatusDto = z.infer<typeof projectOrderStatusSchema>;
