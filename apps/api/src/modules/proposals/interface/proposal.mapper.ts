import type { ProposalDto, PublicProposalDto } from '@vastu/contracts';
import type { PublicProposalView } from '../application/usecases/publicProposal.usecase.js';
import type { ProposalView } from '../application/services/proposalSupport.js';

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toProposalDto({
  proposal: p,
  files,
  createdByName,
  publicUrl,
  userNames,
}: ProposalView): ProposalDto {
  return {
    id: p.id,
    number: p.number,
    kind: p.kind,
    status: p.status,
    leadId: p.leadId,
    customer: p.customer,
    title: p.title,
    productTypes: p.productTypes,
    cubicle: p.cubicle ?? null,
    convertedAt: iso(p.convertedAt),
    items: p.items,
    subtotal: p.subtotal,
    discount: p.discount,
    gstPercent: p.gstPercent,
    taxAmount: p.taxAmount,
    total: p.total,
    quotedAmount: p.quotedAmount,
    files,
    notes: p.notes,
    terms: p.terms,
    templateKey: p.templateKey,
    template: p.template,
    validUntil: iso(p.validUntil),
    publicUrl,
    sentAt: iso(p.sentAt),
    firstSeenAt: iso(p.firstSeenAt),
    lastSeenAt: iso(p.lastSeenAt),
    seenCount: p.seenCount,
    activeSeconds: p.activeSeconds,
    whatsappSends: p.whatsappSends.map((w) => ({
      to: w.to,
      at: w.at.toISOString(),
      by: w.byId ? { id: w.byId, name: userNames.get(w.byId) ?? 'Someone' } : null,
    })),
    createdBy: createdByName ? { id: p.createdById, name: createdByName } : null,
    createdAt: p.createdAt.toISOString(),
  };
}

/** The customer-facing shape: only brochures include the sender’s contact number. */
export function toPublicProposalDto({
  proposal: p,
  files,
  isExpired,
  sentByName,
  sentByPhone,
  company,
}: PublicProposalView): PublicProposalDto {
  return {
    number: p.number,
    kind: p.kind,
    title: p.title,
    issuedAt: (p.sentAt ?? p.createdAt).toISOString(),
    validUntil: iso(p.validUntil),
    isExpired,
    customer: { name: p.customer.name, city: p.customer.city, siteAddress: p.customer.siteAddress },
    items: p.items,
    subtotal: p.subtotal,
    discount: p.discount,
    gstPercent: p.gstPercent,
    taxAmount: p.taxAmount,
    total: p.total,
    quotedAmount: p.quotedAmount,
    files,
    cubicle: p.cubicle ?? null,
    notes: p.notes,
    terms: p.terms,
    template: p.template,
    company: {
      name: company.name,
      tagline: company.tagline,
      address: company.address,
      phone: company.phone,
    },
    sentBy: sentByName ? { name: sentByName, ...(sentByPhone && { phone: sentByPhone }) } : null,
  };
}
