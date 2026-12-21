import { z } from 'zod';

/** A gate pass: what may leave the factory, who is taking it, and whether it has gone. */

export const GATE_PASS_STATUSES = ['ISSUED', 'GONE_OUT', 'CANCELLED'] as const;
export const gatePassStatusSchema = z.enum(GATE_PASS_STATUSES);
export type GatePassStatus = z.infer<typeof gatePassStatusSchema>;
export const GATE_PASS_STATUS_LABEL: Record<GatePassStatus, string> = {
  ISSUED: 'Issued',
  GONE_OUT: 'Gone out',
  CANCELLED: 'Cancelled',
};

const id = z.string().min(1).max(40);
const qty = z.number().finite().gt(0).max(1_000_000);
const person = z.object({ id: z.string(), name: z.string() });

export const gatePassItemSchema = z.object({
  /** The BOQ product; null for something added by hand (a packed box). */
  variantId: z.string().nullable(),
  label: z.string(),
  unit: z.string().nullable(),
  quantity: z.number(),
});
export type GatePassItemDto = z.infer<typeof gatePassItemSchema>;

export const gatePassSchema = z.object({
  id: z.string(),
  number: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  customerName: z.string().nullable(),
  siteAddress: z.string().nullable(),
  status: gatePassStatusSchema,
  items: z.array(gatePassItemSchema),
  carrierName: z.string(),
  carrierPhone: z.string().nullable(),
  vehicleNo: z.string().nullable(),
  note: z.string().nullable(),
  issuedBy: person,
  issuedAt: z.string(),
  goneOut: z.object({ by: person, at: z.string() }).nullable(),
  cancelled: z.object({ by: person, at: z.string(), reason: z.string() }).nullable(),
  /** Gone out, but not taken off inventory (nothing was set aside for it). */
  notDeducted: z.array(z.object({ label: z.string(), quantity: z.number() })),
});
export type GatePassDto = z.infer<typeof gatePassSchema>;

export const gateLineSchema = z.object({
  variantId: z.string(),
  label: z.string(),
  unit: z.string().nullable(),
  total: z.number(),
  /** On passes that have gone out. */
  sent: z.number(),
  /** On passes issued but not yet gone. */
  waiting: z.number(),
  left: z.number(),
  /** Used up in the factory: does not hold up Dispatch. */
  notSending: z.boolean(),
});
export type GateLineDto = z.infer<typeof gateLineSchema>;

export const projectGatePassSchema = z.object({
  projectId: z.string(),
  projectName: z.string(),
  siteAddress: z.string().nullable(),
  /** A pass can be made now; otherwise `blocked` says why. */
  released: z.boolean(),
  blocked: z.string().nullable(),
  dispatchDone: z.boolean(),
  lines: z.array(gateLineSchema),
  passes: z.array(gatePassSchema),
});
export type ProjectGatePassDto = z.infer<typeof projectGatePassSchema>;

export const createGatePassBodySchema = z.object({
  items: z
    .array(
      z
        .object({
          variantId: id.optional(),
          label: z.string().trim().min(1).max(200).optional(),
          quantity: qty,
        })
        .refine((i) => !!i.variantId !== !!i.label, {
          message: 'Choose a product or type what it is',
        }),
    )
    .min(1, 'Add at least one item')
    .max(100),
  carrierName: z.string().trim().min(1).max(120),
  carrierPhone: z.string().trim().max(20).optional(),
  vehicleNo: z.string().trim().max(20).optional(),
  siteAddress: z.string().trim().max(300).optional(),
  note: z.string().trim().max(500).optional(),
});
export type CreateGatePassBodyDto = z.infer<typeof createGatePassBodySchema>;

export const goneOutBodySchema = z.object({
  /** Only asked when the project has no BOQ: was that everything? */
  everything: z.boolean().optional(),
});
export type GoneOutBodyDto = z.infer<typeof goneOutBodySchema>;

export const cancelGatePassBodySchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type CancelGatePassBodyDto = z.infer<typeof cancelGatePassBodySchema>;

export const notSendingBodySchema = z.object({ variantId: id, notSending: z.boolean() });
export type NotSendingBodyDto = z.infer<typeof notSendingBodySchema>;

export const listGatePassesQuerySchema = z.object({ status: gatePassStatusSchema.optional() });
export type ListGatePassesQueryDto = z.infer<typeof listGatePassesQuerySchema>;

export const gatePassReadySchema = z.object({ projectId: z.string(), projectName: z.string() });
export type GatePassReadyDto = z.infer<typeof gatePassReadySchema>;

export const gatePassParamsSchema = z.object({ passId: z.string().regex(/^[a-f\d]{24}$/i) });
export const gatePassProjectParamsSchema = z.object({
  projectId: z.string().regex(/^[a-f\d]{24}$/i),
});
