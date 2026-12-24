import type { UpdateLeadBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { LeadPatch } from '../../domain/lead.entity.js';
import type { LeadRepositoryPort } from '../../domain/lead.repository.port.js';
import type { Actor, LeadAccess } from '../services/leadAccess.js';
import { assertKnownCountry } from '../services/leadCountry.js';
import { addedNumbers, assertNumbersFree } from '../services/leadNumbers.js';
import type { LeadView, LeadViewBuilder } from '../services/leadViews.js';

/** Edits contact details. Status and assignment have their own use cases (they leave a trail). */
export class UpdateLeadUseCase {
  constructor(
    private readonly access: LeadAccess,
    private readonly leads: LeadRepositoryPort,
    private readonly views: LeadViewBuilder,
    private readonly checkProducts: (keys: string[]) => Promise<void> = async () => {},
    private readonly setCustomerPhone: (customerId: string, phone: string) => Promise<void> = async () => {},
  ) {}

  async execute(actor: Actor, id: string, input: UpdateLeadBodyDto): Promise<LeadView> {
    const current = await this.access.load(id, actor);
    // The customer signs in with this number, so on a won lead it is an identity change on the
    // customer account, not a lead edit. Nobody changes it here.
    // A customer added without a number has nothing to sign in with yet, so the first one may be set.
    if (current.status === 'WON' && current.phone && input.phone !== undefined && input.phone !== current.phone) {
      throw AppError.forbidden(
        "A won lead's phone number cannot be changed here: the customer signs in with it.",
      );
    }

    // Only numbers being added are checked, so an old duplicate never blocks an unrelated edit.
    const next = {
      phone: input.phone ?? current.phone,
      altPhone: input.altPhone === undefined ? current.altPhone : input.altPhone,
      otherPhones: input.otherPhones ?? current.otherPhones,
    };
    const added = addedNumbers(current, next);
    if (added.length > 0) await assertNumbersFree(this.leads, added, id);

    await this.checkProducts(input.productsOfInterest ?? []);
    assertKnownCountry(input.country);

    const patch: LeadPatch = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.altPhone !== undefined) patch.altPhone = input.altPhone;
    if (input.otherPhones !== undefined) patch.otherPhones = input.otherPhones;
    if (input.email !== undefined) patch.email = input.email;
    if (input.city !== undefined) patch.city = input.city;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.productsOfInterest !== undefined) patch.productsOfInterest = input.productsOfInterest;
    if (input.source !== undefined) patch.source = input.source;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.address !== undefined) patch.address = input.address;
    if (input.contactName !== undefined) patch.contactName = input.contactName;
    if (input.country !== undefined) patch.country = input.country;
    if (input.nextFollowUpAt !== undefined) patch.nextFollowUpAt = input.nextFollowUpAt;
    if (input.nextAction !== undefined) patch.nextAction = input.nextAction;

    // Before the lead, so a number somebody else signs in with changes nothing.
    if (!current.phone && input.phone && current.customerId) await this.setCustomerPhone(current.customerId, input.phone);

    const updated = await this.leads.update(id, patch);
    if (!updated) throw AppError.notFound('Lead not found.');
    const [view] = await this.views.build([updated]);
    return view!;
  }
}
