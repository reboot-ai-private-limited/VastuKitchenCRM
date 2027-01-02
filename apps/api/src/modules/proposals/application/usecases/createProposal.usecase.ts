import { randomUUID } from 'node:crypto';
import { AppError } from '@/shared/errors/AppError.js';
import {
  TRACKED_BROCHURE_KEY,
  missingBrochureFields,
  type BrochureMaster,
  type CreateProposalBodyDto,
} from '@vastu/contracts';
import { nextNumber } from '../services/proposalNumber.js';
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

export class CreateProposalUseCase {
  constructor(
    private readonly proposals: ProposalRepositoryPort,
    private readonly leads: LeadsGatewayPort,
    private readonly numbers: NumberSequencePort,
    private readonly tokens: PublicTokenPort,
    private readonly settings: ProposalSettingsPort,
    private readonly templates: TemplateResolver,
    private readonly now: () => Date = () => new Date(),
    /** Refuses a product type that is not on the list. */
    private readonly checkProducts: (keys: string[]) => Promise<void> = async () => {},
    private readonly masterEntry?: (id: string, revision: number) => Promise<BrochureMaster>,
  ) {}

  async execute(actor: ActorRef, input: CreateProposalBodyDto): Promise<Proposal> {
    const lead = await this.leads.getLead(actor, input.leadId);
    const now = this.now();
    assertNotInPast(input.validUntil, now);
    if (input.productTypes) await this.checkProducts(input.productTypes);

    const files = input.kind === 'FILES';
    const estimate = input.estimate;
    let estimateFiles: Proposal['files'] = [];
    if (estimate) {
      if (!files || (actor.role !== 'ADMIN' && actor.role !== 'SALES')) throw AppError.forbidden();
      const media = await this.leads.getFinalEstimate(actor, lead.id, estimate.id);
      estimateFiles = [...new Set(estimate.publicIds)].map((publicId) => {
        const source = media.find((m) => m.publicId === publicId);
        if (!source)
          throw AppError.badRequest('The final estimate changed. Review its files again.');
        const { fileName, bytes, resourceType } = source;
        const format =
          source.format || fileName?.match(/\.([a-z0-9]{1,20})$/i)?.[1]?.toLowerCase() || null;
        const kind = format === 'pdf' ? 'PDF' : source.kind;
        return {
          id: randomUUID(),
          publicId,
          bytes,
          resourceType,
          format,
          kind,
          name: fileName?.replace(/\.[^.]+$/, '').slice(0, 120) || 'Estimate',
          byId: actor.id,
          at: now,
        };
      });
    }
    const master = input.brochureMaster;
    if (
      master &&
      (files ||
        input.templateKey !== TRACKED_BROCHURE_KEY ||
        !this.masterEntry ||
        !input.title ||
        !input.notes ||
        missingBrochureFields(input.title, input.notes))
    )
      throw AppError.badRequest('Complete the saved brochure fields before sending.');
    const entry = master ? await this.masterEntry!(master.id, master.revision) : null;
    const videos = input.brochureVideos ?? entry?.videos;
    const chosen = await this.templates.resolve(files ? undefined : input.templateKey);
    // Brochures are sent without prices by the UI. A proposal either states a quoted amount (uploaded quotation)
    // or is built from line items, in which case the grand total IS the quoted amount.
    const items = buildItems(input.items);
    const gstPercent = items.length > 0 ? input.gstPercent : 0;
    const discount = items.length > 0 ? input.discount : 0;
    const { subtotal, taxAmount, total } = computeTotals(items, discount, gstPercent);

    return this.proposals.create({
      number: await nextNumber(this.numbers, input.kind, lead, now),
      kind: input.kind,
      ...(estimate && { files: estimateFiles }),
      ...(entry && {
        files: entry.files.map((f) => ({
          ...f,
          id: randomUUID(),
          format: f.format ?? null,
          resourceType: f.resourceType ?? null,
          byId: actor.id,
          at: now,
        })),
      }),
      leadId: lead.id,
      productTypes: input.productTypes ?? lead.productsOfInterest,
      cubicle: input.cubicle ?? null,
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
      template:
        videos?.length && !files && chosen.key === TRACKED_BROCHURE_KEY
          ? { ...chosen.template, brochureVideos: videos }
          : chosen.template,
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
