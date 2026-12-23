import { DEFAULT_COUNTRY, type CreateLeadBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Lead } from '../../domain/lead.entity.js';
import type { LeadActivityRepositoryPort } from '../../domain/leadActivity.repository.port.js';
import type { LeadEventsPort } from '../../domain/leadEvents.port.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import { canOwnLead, type Actor } from '../services/leadAccess.js';
import { assertKnownCountry } from '../services/leadCountry.js';
import { assertNumbersFree } from '../services/leadNumbers.js';

export class CreateLeadUseCase {
  constructor(
    private readonly leads: LeadRepositoryPort,
    private readonly activities: LeadActivityRepositoryPort,
    private readonly now: () => Date = () => new Date(),
    private readonly events?: LeadEventsPort,
    /** The setting: does a sales person's own lead start as theirs? Off = it goes to the pool. */
    private readonly autoAssign: () => Promise<boolean> = async () => true,
    /** Refuses a product interest that is not on the list. */
    private readonly checkProducts: (keys: string[]) => Promise<void> = async () => {},
  ) {}

  async execute(actor: Actor, input: CreateLeadBodyDto): Promise<Lead> {
    if (input.altPhone === input.phone) {
      throw AppError.badRequest('The alternate number is the same as the phone number.');
    }
    await assertNumbersFree(this.leads, [input.phone, ...(input.altPhone ? [input.altPhone] : [])]);

    await this.checkProducts(input.productsOfInterest ?? []);
    assertKnownCountry(input.country);

    const now = this.now();
    const lead = await this.leads.create({
      name: input.name,
      phone: input.phone,
      altPhone: input.altPhone ?? null,
      email: input.email ?? null,
      city: input.city ?? null,
      notes: input.notes ?? null,
      priority: input.priority ?? null,
      address: input.address ?? null,
      contactName: input.contactName ?? null,
      country: input.country ?? DEFAULT_COUNTRY,
      productsOfInterest: input.productsOfInterest ?? [],
      source: input.source,
      status: 'NEW',
      statusChangedAt: now,
      // Sales or an Admin who adds a lead owns it (when the setting is on); the rest wait in the pool.
      assignedToId: canOwnLead(actor.role) && (await this.autoAssign()) ? actor.id : null,
      lostReason: null,
      customerId: null,
      createdById: actor.id,
    });
    await this.activities.add({
      leadId: lead.id,
      type: 'CREATED',
      byUserId: actor.id,
      at: now,
      data: { source: lead.source },
    });
    this.events?.leadCreated({
      leadId: lead.id,
      leadName: lead.name,
      leadPhone: lead.phone,
      source: lead.source,
      assignedToId: lead.assignedToId,
      byUserId: actor.id,
    });
    return lead;
  }
}
