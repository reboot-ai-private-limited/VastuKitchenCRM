import {
  DEFAULT_PROPOSAL_TEMPLATE_KEY,
  findBuiltinTemplate,
  type ProposalFileKind,
  type QuoteUnit,
  computeQuotationTotals,
  type CubicleQuoteDto,
  type ProposalItemInputDto,
  type ProposalKind,
  type ProposalStatus,
  type ProposalTemplate,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';

export interface ProposalItem {
  title: string;
  description: string | null;
  quantity: number;
  unit: QuoteUnit;
  unitPrice: number;
  /** `round(quantity × unitPrice)`, whole rupees. */
  lineTotal: number;
}

/** Copied from the lead when the proposal is made, so later lead edits cannot change what was sent. */
export interface CustomerSnapshot {
  name: string;
  phone: string;
  city: string | null;
  siteAddress: string | null;
}

export interface WhatsappSend {
  /** The 10-digit number it went to. May differ from the lead's: editing it never changes the lead. */
  to: string;
  at: Date;
  byId: string | null;
  /** WA AGENT's id for the message, to look up delivery later. */
  messageId: string | null;
  /** Client request / idempotency key used for this dispatch. */
  requestId?: string | null;
}

/** A named file on a FILES proposal (design image, video, PDF, document). */
export interface ProposalFile {
  id: string;
  name: string;
  kind: ProposalFileKind;
  publicId: string;
  format: string | null;
  bytes: number | null;
  previewId?: string | undefined;
  resourceType: 'image' | 'video' | 'raw' | null;
  byId: string;
  at: Date;
}

export interface Proposal {
  id: string;
  /** `VK-BR-2026-0001` (brochure) or `VK-PR-2026-0001` (proposal). */
  number: string;
  /** BROCHURE (template, no pricing) or FILES (the proposal: files + quoted amount). */
  kind: ProposalKind;
  leadId: string;
  status: ProposalStatus;
  customer: CustomerSnapshot;
  title: string;
  items: ProposalItem[];
  subtotal: number;
  discount: number;
  /** GST % on (subtotal − discount); 0 when not applicable. */
  gstPercent: number;
  taxAmount: number;
  /** Grand total: subtotal − discount + GST. */
  total: number;
  /** FILES: the quoted amount (₹). Equals `total` when the proposal is a built quotation. */
  quotedAmount: number | null;
  files: ProposalFile[];
  /** Set on a cubicle quotation. */
  cubicle?: CubicleQuoteDto | null;
  /** Product type keys, for filtering. */
  productTypes: string[];
  /** Set on the last proposal sent before the lead was won. */
  convertedAt: Date | null;
  notes: string | null;
  terms: string;
  /** The template chosen, and a frozen copy of it: editing or deleting the template never changes this proposal. */
  templateKey: string;
  template: ProposalTemplate;
  validUntil: Date | null;
  /** Unguessable; the public link is built from it. Stored as-is so the SAME link can be resent. */
  token: string;
  sentAt: Date | null;
  sentById: string | null;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  seenCount: number;
  activeSeconds?: number;
  /** Every WhatsApp template message sent from here: where it went, when and who sent it. */
  whatsappSends: WhatsappSend[];
  createdById: string;
  createdAt: Date;
}

export type NewProposal = Omit<Proposal, 'id' | 'createdAt' | 'whatsappSends' | 'files' | 'convertedAt'> & {
  whatsappSends?: WhatsappSend[];
  files?: ProposalFile[];
};

export type ProposalPatch = Partial<
  Pick<
    Proposal,
    | 'title'
    | 'customer'
    | 'items'
    | 'subtotal'
    | 'discount'
    | 'gstPercent'
    | 'taxAmount'
    | 'total'
    | 'quotedAmount'
    | 'files'
    | 'notes'
    | 'terms'
    | 'validUntil'
    | 'templateKey'
    | 'template'
  >
>;

/** The name part of a proposal number: letters and digits, uppercase. */
export function customerSlug(name: string): string {
  return name.normalize('NFKD').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) || 'CUSTOMER';
}

/** 1 → A … 26 → Z, then ZA … ZZ, ZZA …, so later proposals still sort after earlier ones. */
export function sequenceLetters(n: number): string {
  return 'Z'.repeat(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26));
}

export function buildItems(inputs: ProposalItemInputDto[]): ProposalItem[] {
  return inputs.map((i) => ({
    title: i.title,
    description: i.description ?? null,
    quantity: i.quantity,
    unit: i.unit ?? 'nos',
    unitPrice: i.unitPrice,
    lineTotal: Math.round(i.quantity * i.unitPrice),
  }));
}

/** Subtotal, GST and grand total in whole rupees. The discount may not exceed the subtotal. */
export function computeTotals(
  items: ProposalItem[],
  discount: number,
  gstPercent = 0,
): { subtotal: number; taxAmount: number; total: number } {
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  if (discount > subtotal) {
    throw AppError.badRequest('The discount cannot be more than the subtotal.', [
      { path: ['discount'], message: 'More than the subtotal' },
    ]);
  }
  const { taxAmount, total } = computeQuotationTotals(
    items.map((i) => ({ quantity: 1, unitPrice: i.lineTotal })),
    discount,
    gstPercent,
  );
  return { subtotal, taxAmount, total };
}

const DAY_MS = 86_400_000;

/** `validUntil` is a calendar date, valid through the end of that day. */
export function isExpired(validUntil: Date | null, now: Date): boolean {
  return validUntil !== null && now.getTime() >= validUntil.getTime() + DAY_MS;
}

export function assertNotInPast(validUntil: Date | undefined | null, now: Date): void {
  if (validUntil && isExpired(validUntil, now)) {
    throw AppError.badRequest('The valid-until date is in the past.', [
      { path: ['validUntil'], message: 'Must not be in the past' },
    ]);
  }
}

/**
 * Proposals made before templates existed carry none. They read as the default built-in template,
 * so old links keep working with no data migration.
 */
export function templateOrDefault(
  key: string | null | undefined,
  template: ProposalTemplate | null | undefined,
): { templateKey: string; template: ProposalTemplate } {
  if (key && template) return { templateKey: key, template };
  return {
    templateKey: DEFAULT_PROPOSAL_TEMPLATE_KEY,
    template: findBuiltinTemplate(DEFAULT_PROPOSAL_TEMPLATE_KEY)!,
  };
}
