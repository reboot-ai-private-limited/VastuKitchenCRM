import { TRACKED_BROCHURE_KEY } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { ActorRef, LeadsGatewayPort } from '../../domain/leadsGateway.port.js';
import type { NumberSequencePort } from '../../domain/numberSequence.port.js';
import { type Proposal } from '../../domain/proposal.entity.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type { PublicTokenPort } from '../../domain/publicToken.port.js';
import type { ProposalAccess } from '../services/proposalSupport.js';
import { nextNumber } from '../services/proposalNumber.js';

/**
 * A sent proposal is frozen, so "change the price" means: copy it into a new DRAFT with a new
 * number and a new link. The customer's data is refreshed from the lead; the validity date is not
 * carried over (it would usually already be past).
 */
export class DuplicateProposalUseCase {
  constructor(
    private readonly access: ProposalAccess,
    private readonly proposals: ProposalRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly numbers: NumberSequencePort,
    private readonly tokens: PublicTokenPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(actor: ActorRef, id: string): Promise<Proposal> {
    const source = await this.access.load(id, actor);
    if (source.kind === 'BROCHURE' && source.templateKey === TRACKED_BROCHURE_KEY)
      throw AppError.badRequest('Choose a saved brochure from Brochure Master.');
    const lead = await this.leads.getLead(actor, source.leadId);
    return this.proposals.create({
      number: await nextNumber(this.numbers, source.kind, lead, this.now()),
      productTypes: source.productTypes,
      cubicle: source.cubicle ?? null,
      kind: source.kind,
      leadId: source.leadId,
      status: 'DRAFT',
      customer: {
        name: lead.name,
        phone: lead.phone,
        city: lead.city,
        siteAddress: source.customer.siteAddress,
      },
      title: source.title,
      items: source.items,
      subtotal: source.subtotal,
      discount: source.discount,
      gstPercent: source.gstPercent,
      taxAmount: source.taxAmount,
      total: source.total,
      quotedAmount: source.quotedAmount,
      // Files are not copied: the copy gets its own uploads.
      files: [],
      notes: source.notes,
      terms: source.terms,
      templateKey: source.templateKey,
      template: source.template,
      validUntil: null,
      token: this.tokens.generate(),
      sentAt: null,
      sentById: null,
      firstSeenAt: null,
      lastSeenAt: null,
      seenCount: 0,
      createdById: actor.id,
    });
  }
}
