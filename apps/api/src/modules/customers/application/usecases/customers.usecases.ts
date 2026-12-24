import {
  addCustomerBodySchema,
  type AddCustomerBodyDto,
  type ImportCustomersBodyDto,
  type ImportCustomersResultDto,
  type ListCustomersQueryDto,
  type UpdateCustomerDetailsBodyDto,
} from '@vastu/contracts';
import { permission } from '@/shared/access/permissions.js';
import { scopeFor } from '@/shared/access/scope.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { Actor, IdentityGatewayPort, LeadsGatewayPort, ProjectsGatewayPort } from '../../domain/ports.js';
import type { CustomerView, CustomerViewBuilder, LeadCustomerView } from '../services/customerViews.js';

/** Admin and Office see every customer account, even one no lead points at; a Sales person sees their leads' customers. */
const seesEveryone = (actor: Actor) =>
  scopeFor(actor, 'leads') !== 'assigned' || permission(actor.role, 'customers').scope === 'ALL';

export class ListCustomersUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(
    actor: Actor,
    q: ListCustomersQueryDto,
  ): Promise<{ items: CustomerView[]; total: number }> {
    let views: CustomerView[];
    let total: number;
    if (seesEveryone(actor)) {
      const accounts = await this.identity.accountsPage({
        page: q.page,
        pageSize: q.pageSize,
        ...(q.search ? { search: q.search } : {}),
        ...(q.type ? { ids: await this.leads.idsByProduct(q.type) } : {}),
      });
      total = accounts.total;
      views = await this.views.buildForAccounts(accounts.items, await this.leads.forCustomers(accounts.items.map((a) => a.id)));
    } else {
      const { items, total: n } = await this.leads.list(actor, {
        page: q.page,
        pageSize: q.pageSize,
        ...(q.search ? { search: q.search } : {}),
        ...(q.type ? { type: q.type } : {}),
      });
      total = n;
      views = await this.views.build(items);
    }
    // Customers with a project come first; inside each group the most recently active first.
    views.sort(
      (a, b) =>
        Number(b.projects.length > 0) - Number(a.projects.length > 0) ||
        b.lastActivityAt.getTime() - a.lastActivityAt.getTime(),
    );
    return { items: views, total };
  }
}

/** Removes an empty shell: a customer account with no lead and no project. Admin only (the route says so). */
export class RemoveCustomerUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
    private readonly projects: ProjectsGatewayPort,
  ) {}

  async execute(customerId: string): Promise<void> {
    if (!(await this.identity.account(customerId))) throw AppError.notFound('Customer not found.');
    if ((await this.leads.forCustomers([customerId])).length)
      throw AppError.conflict('This customer has a lead, so it is not removed. Remove or change the lead instead.');
    if ((await this.projects.forCustomers([customerId])).length)
      throw AppError.conflict('This customer has projects, so it is not removed.');
    if (!(await this.identity.deleteCustomer(customerId))) throw AppError.notFound('Customer not found.');
  }
}

export class GetCustomerUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(actor: Actor, customerId: string): Promise<CustomerView> {
    try {
      return (await this.views.build([await this.leads.find(actor, customerId)]))[0]!;
    } catch (err) {
      // No lead behind them: still a customer, for those who see everyone.
      if (!(err instanceof AppError) || err.statusCode !== 404 || !seesEveryone(actor)) throw err;
      const account = await this.identity.account(customerId);
      if (!account) throw err;
      // Someone who sees customers but not leads (Accounts) still gets the lead's details.
      return (await this.views.buildForAccounts([account], await this.leads.forCustomers([customerId])))[0]!;
    }
  }
}

/**
 * Adds someone who is already a customer (they never came through the lead flow). Their account is
 * found or created, and their lead is created (or linked, if they were already a lead). Adding a
 * phone that is already a customer is refused, pointing at the existing one.
 */
export class AddCustomerUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(actor: Actor, input: AddCustomerBodyDto): Promise<LeadCustomerView> {
    const account = await this.identity.ensureCustomer({ name: input.name, phone: input.phone });
    const { lead, outcome } = await this.leads.add(actor, {
      name: input.name,
      phone: input.phone,
      city: input.city ?? null,
      country: input.country,
      address: input.address || null,
      contactName: input.contactName || null,
      customerId: account.id,
    });
    if (outcome === 'existing') {
      throw AppError.conflict('This person is already a customer.', {
        existingCustomerId: lead.customerId,
      });
    }
    return (await this.views.build([lead]))[0]!;
  }
}

/**
 * Bulk add from rows the web app parsed out of a CSV. Each row is validated like the single form, so
 * one bad row never fails the file. People who are already customers (or repeat in the file) are
 * reported and left as they were; people who were already leads are linked, not duplicated.
 */
export class ImportCustomersUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
  ) {}

  async execute(actor: Actor, input: ImportCustomersBodyDto): Promise<ImportCustomersResultDto> {
    const result: ImportCustomersResultDto = { created: 0, linked: 0, existing: [], invalid: [] };
    const seen = new Map<string, string>(); // phone -> customer id, for repeats inside the file

    for (const [index, raw] of input.rows.entries()) {
      const row = index + 1;
      const parsed = addCustomerBodySchema.safeParse({
        name: raw.name,
        phone: raw.phone,
        ...(raw.city?.trim() ? { city: raw.city } : {}),
        ...(raw.country?.trim() ? { country: raw.country.trim().toUpperCase() } : {}),
        ...(raw.address?.trim() ? { address: raw.address } : {}),
      });
      if (!parsed.success) {
        result.invalid.push({
          row,
          errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`),
        });
        continue;
      }
      const data = parsed.data;
      const repeat = data.phone ? seen.get(data.phone) : undefined;
      if (repeat) {
        result.existing.push({ row, phone: data.phone, customerId: repeat });
        continue;
      }
      try {
        const account = await this.identity.ensureCustomer({ name: data.name, phone: data.phone });
        const { lead, outcome } = await this.leads.add(actor, {
          name: data.name,
          phone: data.phone,
          city: data.city ?? null,
          country: data.country,
          address: data.address || null,
          customerId: account.id,
        });
        seen.set(data.phone, account.id);
        if (outcome === 'existing')
          result.existing.push({ row, phone: data.phone, customerId: lead.customerId });
        else if (outcome === 'linked') result.linked++;
        else result.created++;
      } catch (err) {
        // A phone that belongs to staff, or any other refusal, only skips this row.
        result.invalid.push({
          row,
          errors: [
            `phone: ${err instanceof AppError ? err.message : 'Could not add this person.'}`,
          ],
        });
      }
    }
    return result;
  }
}

/**
 * A customer's record is their lead. One with no lead gets it here, so they can be assigned and
 * edited like everyone else. It starts with whoever asked, who then hands it on.
 */
export class EnsureCustomerRecordUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly identity: IdentityGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(actor: Actor, customerId: string): Promise<CustomerView> {
    const account = await this.identity.account(customerId);
    if (!account) throw AppError.notFound('Customer not found.');
    const [existing] = await this.leads.forCustomers([customerId]);
    // Somebody else's lead stays hidden: `find` answers NOT FOUND for it.
    if (existing) return (await this.views.build([await this.leads.find(actor, customerId)]))[0]!;
    const { lead } = await this.leads.add(actor, {
      name: account.name,
      phone: account.phone,
      city: null,
      customerId,
    });
    if (lead.customerId !== customerId)
      throw AppError.conflict('This phone number belongs to another customer.');
    return (await this.views.build([lead]))[0]!;
  }
}

/** The customer's point of contact, city, country and address (their billing address is separate). */
export class UpdateCustomerDetailsUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(
    actor: Actor,
    customerId: string,
    input: UpdateCustomerDetailsBodyDto,
  ): Promise<LeadCustomerView> {
    const lead = await this.leads.updateContact(actor, customerId, input);
    return (await this.views.build([lead]))[0]!;
  }
}

/** "Start new project": the customer's lead goes back into the pipeline (see leads). */
export class StartNewProjectForCustomerUseCase {
  constructor(
    private readonly leads: LeadsGatewayPort,
    private readonly views: CustomerViewBuilder,
  ) {}

  async execute(actor: Actor, customerId: string): Promise<LeadCustomerView> {
    const lead = await this.leads.startNewProject(actor, customerId);
    return (await this.views.build([lead]))[0]!;
  }
}
