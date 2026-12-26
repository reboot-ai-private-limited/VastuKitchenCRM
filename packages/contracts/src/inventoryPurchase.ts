import { unitChoiceSchema } from './units.js';
import { z } from 'zod';
import { paginatedSchema, paginationQuerySchema } from './pagination.js';
import { stockListFilters } from './inventoryReturns.js';

const id = z.string().min(1);
const qty = z.number().finite().gt(0).max(1_000_000);
const money = z.number().int().min(0).max(1_000_000_000);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/**
 * Quotation (RFQ): editable, nothing counted. Confirmed: locked, counted as incoming.
 * Partly received / Received: the receipts. Printing or saving a PDF never changes the status.
 */
export const PO_STATUSES = [
  'QUOTATION',
  'CONFIRMED',
  'PARTLY_RECEIVED',
  'RECEIVED',
  /** Part came, the rest was cancelled: closed with less than was ordered. */
  'CLOSED_SHORT',
  'CANCELLED',
] as const;
export const poStatusSchema = z.enum(PO_STATUSES);
export type PoStatus = z.infer<typeof poStatusSchema>;
export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  QUOTATION: 'Quotation',
  CONFIRMED: 'Confirmed',
  PARTLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  CLOSED_SHORT: 'Partly received · closed',
  CANCELLED: 'Cancelled',
};

/** A line's money: qty × price ÷ `per` (the pieces the price is for), then GST on that. Whole rupees, rounded per line. */
export const orderLineTotals = (quantity: number, unitPrice: number, gstPercent: number, per = 1) => {
  const amount = Math.round((quantity * unitPrice) / per);
  const tax = Math.round((amount * gstPercent) / 100);
  return { amount, tax, total: amount + tax };
};

/* ── charges: money on an order that is not a product ───────────────────── */

/** Quick picks for a charge's name. Any other text is fine too. */
export const CHARGE_SUGGESTIONS = ['Installation', 'Delivery', 'Transport', 'Loading and unloading'] as const;
export const MAX_ORDER_CHARGES = 20;

export const orderChargeInputSchema = z.object({
  label: z.string().trim().min(1, 'Name the charge').max(60),
  /** Whole rupees, before GST. */
  amount: money,
  gstPercent: z.number().int().min(0).max(100).default(0),
});
export type OrderChargeInputDto = z.infer<typeof orderChargeInputSchema>;
export const orderChargesInputSchema = z.array(orderChargeInputSchema).max(MAX_ORDER_CHARGES);

export const orderChargeSchema = z.object({
  label: z.string(),
  amount: z.number().int(),
  gstPercent: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
});
export type OrderChargeDto = z.infer<typeof orderChargeSchema>;

/** All charges together: before GST, the GST, and with it. Each charge is rounded on its own. */
export const chargeTotals = (charges: readonly { amount: number; gstPercent: number }[]) =>
  charges.reduce(
    (n, c) => {
      const t = orderLineTotals(1, c.amount, c.gstPercent);
      return { amount: n.amount + t.amount, tax: n.tax + t.tax, total: n.total + t.total };
    },
    { amount: 0, tax: 0, total: 0 },
  );

export const poLineInputSchema = z.object({
  variantId: id,
  /** A quotation may be saved with 0 here (not decided yet); confirming needs more than 0. */
  quantity: z.number().finite().min(0).max(1_000_000).default(0),
  /** Left out or 0 while it is a quotation; confirming needs a price. */
  unitPrice: money.default(0),
  /** Left out: the product's own GST (or none). */
  gstPercent: z.number().int().min(0).max(100).nullish(),
  /** The unit `quantity` was typed in; it is already converted. Left out keeps what the line had. */
  entry: unitChoiceSchema.nullable().optional(),
});
export type PoLineInputDto = z.infer<typeof poLineInputSchema>;

/** Where an order came from: a project's BOQ made it, or a person typed it. */
export const ORDER_SOURCES = ['BOQ', 'MANUAL'] as const;
export const orderSourceSchema = z.enum(ORDER_SOURCES);
export type OrderSource = z.infer<typeof orderSourceSchema>;

export const poCustomerSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(20).nullish().transform((v) => v || null),
});
export type PoCustomerDto = z.infer<typeof poCustomerSchema>;

const poFields = {
  vendorId: id,
  /** Who and what the goods are meant for, when known. A label only: it reserves nothing. */
  customer: poCustomerSchema.nullish(),
  projectId: z.string().nullish(),
  expectedDate: dateOnly.nullish().transform((v) => v ?? null),
  note: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null),
  lines: z.array(poLineInputSchema).min(1, 'Add at least one line').max(200),
  /** Installation, delivery and the like. Left out on an edit: they stay as they are. */
  charges: orderChargesInputSchema.optional(),
};
export const createPoBodySchema = z
  .object({
    ...poFields,
    /** Only a project BOQ sets this: the sales order these goods are bought for, so they can go straight to the customer. */
    salesOrderId: z.string().optional(),
  })
  .superRefine(noDuplicateVariants);
export type CreatePoBodyDto = z.infer<typeof createPoBodySchema>;
export const updatePoBodySchema = z.object(poFields).partial().superRefine(noDuplicateVariants);
export type UpdatePoBodyDto = z.infer<typeof updatePoBodySchema>;

function noDuplicateVariants(v: { lines?: { variantId: string }[] | undefined }, ctx: z.RefinementCtx) {
  const ids = (v.lines ?? []).map((l) => l.variantId);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A product appears twice. Combine its quantity.' });
  }
}

export const poLineSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
  receivedQuantity: z.number(),
  /** Stock units that `unitPrice` is for (a box), else 1. Quantities are always in stock units. */
  per: z.number(),
  perName: z.string().nullable(),
  choices: z.array(unitChoiceSchema),
  /** The unit the quantity was typed in, when not the stock unit. */
  entry: unitChoiceSchema.nullable(),
  unitPrice: z.number().int(),
  gstPercent: z.number().int(),
  amount: z.number().int(),
  tax: z.number().int(),
  total: z.number().int(),
});
export type PoLineDto = z.infer<typeof poLineSchema>;

export const receiptStatusSchema = z.enum(['READY', 'DONE', 'CANCELLED']);
export type ReceiptStatus = z.infer<typeof receiptStatusSchema>;

export const receiptLineSchema = z.object({
  id: z.string(),
  productId: z.string(),
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  /** What is still to come on this receipt (READY), or what was expected. */
  expected: z.number(),
  /** What actually came in (DONE). */
  received: z.number(),
  /** On the whole order: how many of this product were ordered, and how many have come so far. */
  orderedTotal: z.number(),
  receivedSoFar: z.number(),
});
export type ReceiptLineDto = z.infer<typeof receiptLineSchema>;

export const receiptSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: receiptStatusSchema,
  purchaseOrderId: z.string(),
  purchaseOrderNumber: z.string(),
  vendorName: z.string().nullable(),
  /** The customer order these goods were bought for: they may go straight there (and the order is still open). */
  directTo: z.object({ salesOrderNumber: z.string(), customerName: z.string(), beforeDispatch: z.boolean().optional() }).nullable(),
  lines: z.array(receiptLineSchema),
  /** Where it was put away (DONE). */
  location: z.string().nullable(),
  doneAt: z.string().nullable(),
  doneBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
});
export type ReceiptDto = z.infer<typeof receiptSchema>;

export const purchaseOrderSchema = z.object({
  id: z.string(),
  number: z.string(),
  status: poStatusSchema,
  vendor: z.object({ id: z.string(), name: z.string(), gstin: z.string().nullable(), address: z.string().nullable() }),
  expectedDate: z.string().nullable(),
  note: z.string().nullable(),
  source: orderSourceSchema,
  customer: z.object({ id: z.string(), name: z.string(), phone: z.string().nullable() }).nullable(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  lines: z.array(poLineSchema),
  charges: z.array(orderChargeSchema),
  /** Products only, before GST. */
  subtotal: z.number().int(),
  /** Charges, before GST. */
  chargesAmount: z.number().int(),
  /** GST on products and charges. */
  taxAmount: z.number().int(),
  total: z.number().int(),
  /** What actually came: received quantity × price, with GST (the same rounding as the lines). */
  receivedSubtotal: z.number().int(),
  /** Charges count in full once anything has arrived. */
  receivedChargesAmount: z.number().int(),
  receivedTaxAmount: z.number().int(),
  receivedTotal: z.number().int(),
  /** Bought for a customer's order (from a project BOQ): the goods may go straight to them. */
  directTo: z.object({ salesOrderId: z.string(), salesOrderNumber: z.string(), customerName: z.string(), projectId: z.string().nullable() }).nullable(),
  receipts: z.array(z.object({ id: z.string(), number: z.string(), status: receiptStatusSchema })),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  confirmedAt: z.string().nullable(),
});
export type PurchaseOrderDto = z.infer<typeof purchaseOrderSchema>;

/** What one vendor has sold us: totals, and each product's price over time. Quotations and cancelled orders do not count. */
export const vendorPriceSchema = z.object({
  variantId: z.string(),
  code: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  lastPrice: z.number().int(),
  minPrice: z.number().int(),
  maxPrice: z.number().int(),
  totalQuantity: z.number(),
  lastAt: z.string(),
  history: z.array(
    z.object({
      at: z.string(),
      poId: z.string(),
      poNumber: z.string(),
      quantity: z.number(),
      unitPrice: z.number().int(),
    }),
  ),
});
export type VendorPriceDto = z.infer<typeof vendorPriceSchema>;
export const vendorOverviewSchema = z.object({
  orders: z.number().int(),
  openOrders: z.number().int(),
  valueBought: z.number().int(),
  /** Units ordered and not yet received. */
  toReceive: z.number(),
  prices: z.array(vendorPriceSchema),
});
export type VendorOverviewDto = z.infer<typeof vendorOverviewSchema>;
export const vendorParamsSchema = z.object({ vendorId: z.string().regex(/^[a-f\d]{24}$/i) });

export const listPoQuerySchema = paginationQuerySchema.extend({
  status: poStatusSchema.optional(),
  vendorId: z.string().optional(),
  source: orderSourceSchema.optional(),
});
export type ListPoQueryDto = z.infer<typeof listPoQuerySchema>;
export const poPageSchema = paginatedSchema(purchaseOrderSchema);
export const poParamsSchema = z.object({ poId: z.string().regex(/^[a-f\d]{24}$/i) });

export const listReceiptsQuerySchema = paginationQuerySchema.extend({
  status: receiptStatusSchema.optional(),
  ...stockListFilters,
});
export type ListReceiptsQueryDto = z.infer<typeof listReceiptsQuerySchema>;
export const receiptsPageSchema = paginatedSchema(receiptSchema);
export const receiptParamsSchema = z.object({ receiptId: z.string().regex(/^[a-f\d]{24}$/i) });

/** What actually arrived and where it was put. Less than expected leaves a backorder receipt. */
export const validateReceiptBodySchema = z
  .object({
    /** Where it is put away. Left out when the goods go straight to the customer (`direct`). */
    locationId: id.optional(),
    /** Goods go straight to the customer or site of the order they were bought for, and never sit on a shelf. */
    direct: z.boolean().optional(),
    earlyReason: z.string().trim().min(3).max(300).optional(),
    lines: z.array(z.object({ lineId: id, quantity: z.number().finite().min(0).max(1_000_000) })).min(1),
    requestId: z.string().min(8).max(64).optional(),
  })
  .refine((v) => v.direct === true || !!v.locationId, { path: ['locationId'], message: 'Pick where it is put away.' });
export type ValidateReceiptBodyDto = z.infer<typeof validateReceiptBodySchema>;
