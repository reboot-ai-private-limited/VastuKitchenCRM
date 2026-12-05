import { type CreateProposalBodyDto, type ProposalKind } from '@vastu/contracts';
import {
  assertNotInPast,
  buildItems,
  computeTotals,
  type Proposal,
} from '../../domain/proposal.entity.js';
import type { ActorRef, LeadsGatewayPort } from '../../domain/leadsGateway.port.js';
import type { NumberSequencePort } from '../../domain/numberSequence.port.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type { PublicTokenPort } from '../../domain/publicToken.port.js';
import type { ProposalSettingsPort } from '../../domain/settings.port.js';
import type { TemplateResolver } from '../services/templateResolver.js';

/** `VK-BR-2026-0001` for a brochure, `VK-PR-2026-0001` for a proposal. */
export function formatNumber(year: number, seq: number, kind: ProposalKind): string {
  return `VK-${kind === 'FILES' ? 'PR' : 'BR'}-${year}-${String(seq).padStart(4, '0')}`;
}

export class CreateProposalUseCase {
  constructor(
    private readonly proposals: ProposalRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly numbers: NumberSequencePort,
    private readonly tokens: PublicTokenPort,
    private readonly settings: ProposalSettingsPort,
    private readonly templates: TemplateResolver,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(actor: ActorRef, input: CreateProposalBodyDto): Promise<Proposal> {
    const lead = await this.leads.getLead(actor, input.leadId);
    const now = this.now();
    assertNotInPast(input.validUntil, now);

    const files = input.kind === 'FILES';
    const chosen = await this.templates.resolve(files ? undefined : input.templateKey);
    // Brochures are sent without prices by the UI. A proposal either states a quoted amount (uploaded quotation)
    // or is built from line items, in which case the grand total IS the quoted amount.
    const items = buildItems(input.items);
    const gstPercent = items.length > 0 ? input.gstPercent : 0;
    const discount = items.length > 0 ? input.discount : 0;
    const { subtotal, taxAmount, total } = computeTotals(items, discount, gstPercent);

    return this.proposals.create({
      number: formatNumber(
        now.getFullYear(),
        await this.numbers.next(now.getFullYear(), input.kind),
        input.kind,
      ),
      kind: input.kind,
      leadId: lead.id,
      status: 'DRAFT',
      customer: {
        name: lead.name,
        phone: lead.phone,
        city: lead.city,
        siteAddress: input.siteAddress ?? null,
      },
      title: input.title ?? (files ? 'Design proposal' : 'Vastu Kitchen brochure'),
      items,
      subtotal,
      discount,
      gstPercent,
      taxAmount,
      total,
      quotedAmount: files ? (items.length > 0 ? total : (input.quotedAmount ?? null)) : null,
      notes: input.notes ?? null,
      terms: input.terms ?? (await this.settings.defaultTerms()),
      templateKey: chosen.key,
      template: chosen.template,
      validUntil: input.validUntil ?? null,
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
