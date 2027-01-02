import { z } from 'zod';
import { phoneSchema } from './identity.js';
import { countryCodeSchema, leadStatusSchema } from './leads.js';
import { productTypeKeySchema } from './productTypes.js';
import { STATE_CODES } from './states.js';
import { paginatedSchema } from './pagination.js';
import { projectStageSchema } from './projects.js';

const person = z.object({ id: z.string(), name: z.string() });

export const MAX_CUSTOMER_IMPORT_ROWS = 500;

/**
 * A customer: a person with an account (`id` is the CUSTOMER user). Their lead is their record and
 * their timeline: one phone, one lead, so there is nothing to merge.
 */
export const customerSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  city: z.string().nullable(),
  /** Who to ask for, from their lead. */
  contactName: z.string().nullable().default(null),
  /** Country code and street address, from their lead. Not the billing address. */
  country: z.string().nullable().default(null),
  address: z.string().nullable().default(null),
  /** Their lead's product interests (type keys): the customer's tags. Empty with no lead. */
  productTypes: z.array(z.string()),
  /** The lead behind this customer (its timeline is theirs); null for an account that has none. */
  leadId: z.string().nullable(),
  leadStatus: leadStatusSchema.nullable(),
  /** The Sales person who owns the lead. */
  owner: person.nullable(),
  /** Newest first. */
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      orderNumber: z.string().nullish(),
      stage: projectStageSchema,
      createdAt: z.string(),
    }),
  ),
  projectsCount: z.number().int(),
  /** Not closed yet. */
  activeProjects: z.number().int(),
  /** `leadStatus` is not WON/LOST: a new project is being worked on. */
  startedAgain: z.boolean(),
  lastActivityAt: z.string(),
  createdAt: z.string(),
  /** What is missing: no lead behind them, or no project yet. */
  flags: z.array(z.enum(['NO_LEAD', 'NO_PROJECT'])),
  /** A customer needs a lead or a project; with neither, the account is an empty shell (Admin may remove it). */
  valid: z.boolean(),
});
export type CustomerDto = z.infer<typeof customerSchema>;

export const customerIdParamsSchema = z.object({ customerId: z.string().min(1) });

export const listCustomersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
  search: z.string().trim().min(1).optional(),
  /** Only customers tagged with this product type. */
  type: productTypeKeySchema.optional(),
});
export type ListCustomersQueryDto = z.infer<typeof listCustomersQuerySchema>;
export const customerPageSchema = paginatedSchema(customerSchema);

/** Blank means the customer has no number yet; anything typed must be a real one. */
const optionalPhone = z
  .string()
  .default('')
  .transform((raw, ctx) => {
    if (!raw.trim()) return '';
    const parsed = phoneSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    ctx.addIssue({ code: 'custom', message: parsed.error.issues[0]?.message ?? 'Enter a valid number' });
    return z.NEVER;
  });

export const addCustomerBodySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  phone: optionalPhone,
  city: z.string().trim().max(120).optional(),
  contactName: z.string().trim().max(120).optional(),
  country: countryCodeSchema.optional(),
  address: z.string().trim().max(500).optional(),
});
export type AddCustomerBodyDto = z.infer<typeof addCustomerBodySchema>;

/** Where the customer is. Send `null` to clear a field. */
export const updateCustomerDetailsBodySchema = z.object({
  city: z.string().trim().max(120).nullable(),
  /** Left out (older apps) means unchanged. */
  contactName: z.string().trim().max(120).nullable().optional(),
  country: countryCodeSchema,
  address: z.string().trim().max(500).nullable(),
});
export type UpdateCustomerDetailsBodyDto = z.infer<typeof updateCustomerDetailsBodySchema>;

/** Rows come from a CSV the web app parsed; each is validated on its own, so one bad row never fails the file. */
export const importCustomersBodySchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string(),
        phone: z.string().default(''),
        city: z.string().optional(),
        country: z.string().optional(),
        address: z.string().optional(),
      }),
    )
    .min(1)
    .max(MAX_CUSTOMER_IMPORT_ROWS),
});
export type ImportCustomersBodyDto = z.infer<typeof importCustomersBodySchema>;

export const importCustomersResultSchema = z.object({
  /** New customers (an account and a lead were made). */
  created: z.number().int(),
  /** Already a lead: it was linked to the new account instead of duplicated. */
  linked: z.number().int(),
  /** Already a customer (or repeated in the file): left as they were. */
  existing: z.array(z.object({ row: z.number().int(), phone: z.string(), customerId: z.string() })),
  invalid: z.array(z.object({ row: z.number().int(), errors: z.array(z.string()) })),
});
export type ImportCustomersResultDto = z.infer<typeof importCustomersResultSchema>;

/* ── GST / billing ────────────────────────────────────────────────────────── */

/** 2 digits of state, the PAN (5 letters, 4 digits, a letter), an entity code, `Z`, a check digit. */
export const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

const orNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const customerBillingBodySchema = z.object({
  /** The name to invoice, when it differs from the customer's. */
  billingName: orNull(160),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || GSTIN_PATTERN.test(v), 'That is not a valid GSTIN'),
  address: orNull(500),
  state: z.enum(STATE_CODES).nullish().transform((v) => v ?? null),
  pincode: orNull(6).refine((v) => v === null || /^\d{5,6}$/.test(v), 'Enter 5 or 6 digits'),
});
export type CustomerBillingBodyDto = z.input<typeof customerBillingBodySchema>;

export const customerBillingSchema = z.object({
  billingName: z.string().nullable(),
  gstin: z.string().nullable(),
  address: z.string().nullable(),
  state: z.string().nullable(),
  pincode: z.string().nullable(),
  /** Null when nothing has been entered yet. */
  updatedAt: z.string().nullable(),
});
export type CustomerBillingDto = z.infer<typeof customerBillingSchema>;
