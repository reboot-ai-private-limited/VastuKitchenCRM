import { brochureVideosSchema } from './brochureVideo.js';
import { toWaDigits } from './phone.js';
import { z } from 'zod';
import { phoneSchema } from './identity.js';
import { productTypeKeySchema, productTypeKeysSchema } from './productTypes.js';
import { paginatedSchema } from './pagination.js';
import { proposalTemplateSchema } from './proposalTemplates.js';
import { whatsappTemplateSchema } from './whatsapp.js';

/** Permanent deletion requires an explicitly designated super admin. */
export function canDeleteProposal(actor?: { role: string; isLead?: boolean | undefined } | null) {
  return actor?.role === 'ADMIN' && actor.isLead === true;
}

export function brochureWhatsappUrl(
  phone: string,
  name: string,
  title: string,
  link: string,
  sender?: string | null,
) {
  const first = name.trim().split(/\s+/)[0];
  const message = [
    'Hi, ' + first,
    'Here is your ' +
      title +
      ' brochure. Let me know if you have any questions or would like a consultation.',
    'Regards,',
    sender,
    'Team Vaastu Kitchen',
    '',
    link,
  ]
    .filter((line) => line != null)
    .join('\n');
  return 'https://wa.me/' + toWaDigits(phone) + '?text=' + encodeURIComponent(message);
}

export const PROPOSAL_STATUSES = ['DRAFT', 'SENT'] as const;
export const proposalStatusSchema = z.enum(PROPOSAL_STATUSES);
export type ProposalStatus = z.infer<typeof proposalStatusSchema>;

export const MAX_PROPOSAL_ITEMS = 50;

/** Units a quotation line can be priced in. */
export const QUOTE_UNITS = [
  'nos',
  'sq.ft',
  'r.ft',
  'unit',
  'set',
  'job',
  'lot',
  'sheet',
  'kg',
  'm',
  'box',
  'litre',
] as const;
export const quoteUnitSchema = z.enum(QUOTE_UNITS);
/** How a unit reads: `nos` (numbers) is shown as pieces. */
export const unitLabel = (unit: string): string => (unit === 'nos' ? 'pcs' : unit);
export type QuoteUnit = z.infer<typeof quoteUnitSchema>;

/** The default GST slabs (0 = not applicable). The live list is the GST master (Inventory → Masters). */
export const GST_RATES = [0, 5, 12, 18, 28] as const;
/** Any whole percent: the slabs on offer come from the GST master, which can gain or lose entries. */
export const gstRateSchema = z.number().int().min(0).max(100);

const chosenColourSchema = z.object({
  /** The choice it belongs to, as printed: "Board colour". */
  label: z.string().trim().min(1).max(40),
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().max(60),
  publicId: z.string().max(300).nullable(),
});
/**
 * What makes a quotation a CUBICLE quotation (it then prints as Vaastu Cubicles): the market it was
 * priced for and the colours chosen. The prices themselves are its ordinary line items.
 */
export const cubicleQuoteSchema = z.object({
  /** The country's name as printed; may be one that has no price list. */
  country: z.string().trim().min(1).max(60),
  segment: z.string().trim().min(1).max(30).nullable(),
  /** The pictured options used on its lines. Each line names its own choices. */
  colours: z.array(chosenColourSchema).max(40).default([]),
});
export type CubicleQuoteDto = z.infer<typeof cubicleQuoteSchema>;

/**
 * One place for the quotation maths so the web preview and the API agree to the rupee:
 * lines = round(qty × rate); taxable = subtotal − discount; tax = round(taxable × gst%); total = taxable + tax.
 */
export function computeQuotationTotals(
  items: Array<{ quantity: number; unitPrice: number }>,
  discount: number,
  gstPercent: number,
) {
  const lines = items.map((i) => Math.round(i.quantity * i.unitPrice));
  const subtotal = lines.reduce((a, b) => a + b, 0);
  const taxable = subtotal - discount;
  const taxAmount = Math.round((Math.max(0, taxable) * gstPercent) / 100);
  return { lines, subtotal, taxable, taxAmount, total: taxable + taxAmount };
}

/**
 * Two kinds of document share this module and its sending machinery (link, WhatsApp, seen):
 *  - BROCHURE: the template-built company brochure. NO pricing. Sending it sets BROCHURE_SENT.
 *  - FILES: the PROPOSAL — named files (design images, videos, PDFs, documents) plus an optional
 *    quoted amount. Sending it sets PROPOSAL_SENT; when the lead is won, the quoted amount becomes
 *    the project's order value.
 */
export const PROPOSAL_KINDS = ['BROCHURE', 'FILES'] as const;
export const proposalKindSchema = z.enum(PROPOSAL_KINDS);
export type ProposalKind = z.infer<typeof proposalKindSchema>;

export const PROPOSAL_FILE_KINDS = ['IMAGE', 'VIDEO', 'PDF', 'DOC', 'FILE'] as const;
export const proposalFileKindSchema = z.enum(PROPOSAL_FILE_KINDS);
export type ProposalFileKind = z.infer<typeof proposalFileKindSchema>;
export const MAX_PROPOSAL_FILES = 40;

export const proposalFileSchema = z.object({
  id: z.string(),
  /** What the customer sees, e.g. "Kitchen 3D view". */
  name: z.string(),
  kind: proposalFileKindSchema,
  publicId: z.string(),
  format: z.string().nullable(),
  bytes: z.number().int().nullable(),
  url: z.string(),
  thumbUrl: z.string().nullable(),
  /** Large picture for a viewer: the photo, or a PDF's first page. */
  previewUrl: z.string().nullable(),
  downloadUrl: z.string(),
});
export type ProposalFileDto = z.infer<typeof proposalFileSchema>;

export const addProposalFileBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: proposalFileKindSchema,
  publicId: z.string().min(1).max(300),
  format: z.string().trim().toLowerCase().max(20).optional(),
  bytes: z.number().int().positive().optional(),
  resourceType: z.enum(['image', 'video', 'raw']).optional(),
});
export type AddProposalFileBodyDto = z.infer<typeof addProposalFileBodySchema>;

export const renameProposalFileBodySchema = z.object({ name: z.string().trim().min(1).max(120) });
export const proposalFileParamsSchema = z.object({
  id: z.string().min(1),
  fileId: z.string().min(1),
});

/** Whole rupees everywhere: no paise, so no floating-point rounding in totals. */
const rupees = z.number().int().min(0).max(1_000_000_000);

export const proposalItemInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(1000).optional(),
  quantity: z.number().positive().max(100_000),
  /** Unit the rate is per. Omitted: `nos`. */
  unit: quoteUnitSchema.optional(),
  unitPrice: rupees,
});
export type ProposalItemInputDto = z.infer<typeof proposalItemInputSchema>;

export const proposalItemSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  quantity: z.number(),
  unit: quoteUnitSchema,
  unitPrice: z.number().int(),
  /** `round(quantity × unitPrice)`, in rupees. */
  lineTotal: z.number().int(),
});
export type ProposalItemDto = z.infer<typeof proposalItemSchema>;

const proposalFields = {
  title: z.string().trim().min(1).max(200),
  siteAddress: z.string().trim().min(1).max(500),
  /** Brochures carry no pricing: always empty for new documents. */
  items: z.array(proposalItemInputSchema).max(MAX_PROPOSAL_ITEMS),
  /** A flat amount in rupees, not more than the subtotal. */
  discount: rupees,
  notes: z.string().trim().min(1).max(2000),
  /** Replaces the default terms for this proposal. */
  terms: z.string().trim().min(1).max(5000),
  validUntil: z.coerce.date(),
};

export const createProposalBodySchema = z.object({
  estimate: z.object({
    id: z.string().min(1).max(100),
    publicIds: z.array(z.string().min(1).max(300)).min(1).max(50),
  }).optional(),
  brochureVideos: brochureVideosSchema.optional(),
  brochureMaster: z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).optional(),
  leadId: z.string().min(1),
  /** BROCHURE (default) or FILES (a proposal). */
  kind: proposalKindSchema.default('BROCHURE'),
  title: proposalFields.title.optional(),
  siteAddress: proposalFields.siteAddress.optional(),
  items: proposalFields.items.default([]),
  /** FILES: the price quoted, in whole rupees (optional). */
  quotedAmount: rupees.optional(),
  discount: proposalFields.discount.default(0),
  /** GST % added after the discount (quotation builder). */
  gstPercent: gstRateSchema.default(0),
  cubicle: cubicleQuoteSchema.optional(),
  notes: proposalFields.notes.optional(),
  /** Empty: every term was removed. Left out: the default terms. */
  terms: z.string().trim().max(5000).optional(),
  validUntil: proposalFields.validUntil.optional(),
  /** A template key (built-in or custom). Omitted: the default template. */
  templateKey: z.string().min(1).max(60).optional(),
  /** Product type keys (Settings → Product types). Omitted: the lead's product interests. */
  productTypes: productTypeKeysSchema.optional(),
}).refine((body) => body.kind !== 'BROCHURE' || !!body.brochureMaster, {
  message: 'Choose a saved brochure from Brochure Master.',
  path: ['brochureMaster'],
});
export type CreateProposalBodyDto = z.infer<typeof createProposalBodySchema>;

/** Drafts only. `null` clears an optional field; omit a key to leave it alone. */
export const updateProposalBodySchema = z
  .object({
    title: proposalFields.title,
    siteAddress: proposalFields.siteAddress.nullable(),
    items: proposalFields.items,
    discount: proposalFields.discount,
    gstPercent: gstRateSchema,
    quotedAmount: rupees.nullable(),
    notes: proposalFields.notes.nullable(),
    terms: proposalFields.terms,
    validUntil: proposalFields.validUntil.nullable(),
    /** Drafts only: re-snapshots the chosen template into the proposal. */
    templateKey: z.string().min(1).max(60),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProposalBodyDto = z.infer<typeof updateProposalBodySchema>;

/** The product types are only a label, so they can be changed after sending too. */
export const setProposalTypesBodySchema = z.object({ productTypes: productTypeKeysSchema });
export type SetProposalTypesBodyDto = z.infer<typeof setProposalTypesBodySchema>;

export const proposalIdParamsSchema = z.object({ id: z.string().min(1) });
export const proposalTokenParamsSchema = z.object({ token: z.string().min(16).max(200) });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const listProposalsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  leadId: z.string().min(1).optional(),
  status: proposalStatusSchema.optional(),
  kind: proposalKindSchema.optional(),
  /** Matches the number, title, customer name or phone. */
  search: z.string().trim().min(1).max(100).optional(),
  /** `true`: only the proposals that converted their lead to Won. */
  won: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** A product type key. */
  type: productTypeKeySchema.optional(),
  /** Days in India time, both included: of the win when `won`, else of creation. */
  from: day.optional(),
  to: day.optional(),
});
export type ListProposalsQueryDto = z.infer<typeof listProposalsQuerySchema>;

export const proposalSchema = z.object({
  id: z.string(),
  number: z.string(),
  kind: proposalKindSchema,
  status: proposalStatusSchema,
  leadId: z.string(),
  productTypes: z.array(z.string()),
  /** When this proposal converted the lead to Won; null if it did not. */
  convertedAt: z.string().nullable(),
  customer: z.object({
    name: z.string(),
    phone: z.string(),
    city: z.string().nullable(),
    siteAddress: z.string().nullable(),
  }),
  title: z.string(),
  items: z.array(proposalItemSchema),
  subtotal: z.number().int(),
  discount: z.number().int(),
  gstPercent: z.number().int(),
  taxAmount: z.number().int(),
  /** Grand total: subtotal − discount + GST. */
  total: z.number().int(),
  /** FILES: the quoted amount (₹), or null. With a built quotation it equals `total`. */
  quotedAmount: z.number().int().nullable(),
  /** FILES: the files, in order. */
  files: z.array(proposalFileSchema),
  /** Set on a cubicle quotation. */
  cubicle: cubicleQuoteSchema.nullable().optional(),
  notes: z.string().nullable(),
  terms: z.string(),
  /** The template this proposal was made with, and a snapshot of it: later edits to the template never change a sent proposal. */
  templateKey: z.string(),
  template: proposalTemplateSchema,
  validUntil: z.string().nullable(),
  /** Present once the proposal has been sent. */
  publicUrl: z.string().nullable(),
  sentAt: z.string().nullable(),
  firstSeenAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  seenCount: z.number().int(),
  activeSeconds: z.number().int().nonnegative().optional(),
  /** Each time it was sent as a WhatsApp message from here (newest last). */
  whatsappSends: z.array(
    z.object({
      to: z.string(),
      at: z.string(),
      by: z.object({ id: z.string(), name: z.string() }).nullable(),
    }),
  ),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
});
export type ProposalDto = z.infer<typeof proposalSchema>;

export const proposalPageSchema = paginatedSchema(proposalSchema);

export const sendProposalResponseSchema = z.object({
  proposal: proposalSchema,
  /** The link to share. Identical every time this proposal is sent. */
  publicUrl: z.string(),
  /** Opens WhatsApp with the customer's number and a ready message. */
  whatsappUrl: z.string(),
});
export type SendProposalResponseDto = z.infer<typeof sendProposalResponseSchema>;

/** Send as a WhatsApp template message. `phone` defaults to the lead's number and never changes it. */
export const sendProposalWhatsappBodySchema = z
  .object({
    phone: phoneSchema.optional(),
    /**
     * Send this WA AGENT-approved template instead of the default `proposal_share`: a brochure with
     * its own cover image. `variables` fill the template's slots; any `button.*` slot is set to the
     * proposal's link code by the server, and `body.1` defaults to the customer's first name.
     */
    template: z
      .object({
        id: z.string().min(1).max(200),
        variables: z.record(z.string().max(1000)).default({}),
        /** Public https link replacing the template's header image. */
        headerMediaLink: z.string().url().max(1000).startsWith('https://').optional(),
      })
      .optional(),
    /** One per confirm click: a double click or a retry sends once. */
    requestId: z.string().min(8).max(64).optional(),
    /**
     * Attach the quotation PDF as the message's document header, using the server's configured PDF
     * template (`WA_AGENT_PROPOSAL_PDF_TEMPLATE_ID`). Needs a proposal built from line items.
     */
    attachPdf: z.boolean().optional(),
  });
/** The configured proposal WhatsApp templates, with their wording and picture for the preview. */
export const proposalWhatsappTemplatesSchema = z.object({
  /** The message with the proposal link (`WA_AGENT_PROPOSAL_TEMPLATE_ID`); `null` when not found. */
  link: whatsappTemplateSchema.nullable(),
  /** The message with the quotation PDF attached; `null` when none is configured. */
  pdf: whatsappTemplateSchema.nullable(),
  /** `{{3}}` in both templates: the company name the customer sees. */
  companyName: z.string(),
});
export type ProposalWhatsappTemplatesDto = z.infer<typeof proposalWhatsappTemplatesSchema>;

export type SendProposalWhatsappBodyDto = z.infer<typeof sendProposalWhatsappBodySchema>;

export const sendProposalWhatsappResponseSchema = sendProposalResponseSchema.extend({
  /** The 10-digit number the message went to. */
  sentTo: z.string(),
  /** `sent`: WhatsApp accepted it. `not_configured`: sending from here is not set up, so use `whatsappUrl`. */
  delivery: z.enum(['sent', 'not_configured']),
});
export type SendProposalWhatsappResponseDto = z.infer<typeof sendProposalWhatsappResponseSchema>;

/** What the customer's page shows. Deliberately small: nothing internal. */
export const publicProposalSchema = z.object({
  number: z.string(),
  kind: proposalKindSchema,
  title: z.string(),
  issuedAt: z.string(),
  validUntil: z.string().nullable(),
  isExpired: z.boolean(),
  customer: z.object({
    name: z.string(),
    city: z.string().nullable(),
    siteAddress: z.string().nullable(),
  }),
  items: z.array(proposalItemSchema),
  subtotal: z.number().int(),
  discount: z.number().int(),
  gstPercent: z.number().int(),
  taxAmount: z.number().int(),
  total: z.number().int(),
  quotedAmount: z.number().int().nullable(),
  files: z.array(proposalFileSchema),
  cubicle: cubicleQuoteSchema.nullable().optional(),
  notes: z.string().nullable(),
  terms: z.string(),
  template: proposalTemplateSchema,
  company: z.object({
    name: z.string(),
    tagline: z.string(),
    address: z.string(),
    phone: z.string(),
  }),
  /** Brochures include the active sender’s contact number. */
  sentBy: z.object({ name: z.string(), phone: z.string().optional() }).nullable(),
});
export type PublicProposalDto = z.infer<typeof publicProposalSchema>;

export const seenResponseSchema = z.object({});

/** A product the quotation builder can pick: a stock item with its optional selling rate. */
export const catalogItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: quoteUnitSchema,
  /** Whole rupees per unit, or null when none is set: the seller types it. */
  rate: z.number().int().nullable(),
});
export type CatalogItemDto = z.infer<typeof catalogItemSchema>;

export const catalogQuerySchema = z.object({ search: z.string().trim().max(100).optional() });

/** Stock units → quotation units (a piece is a "nos", a foot a running foot). */
export const stockUnitToQuoteUnit = (u: string): QuoteUnit =>
  u === 'pcs'
    ? 'nos'
    : u === 'ft'
      ? 'r.ft'
      : (QUOTE_UNITS as readonly string[]).includes(u)
        ? (u as QuoteUnit)
        : 'nos';
