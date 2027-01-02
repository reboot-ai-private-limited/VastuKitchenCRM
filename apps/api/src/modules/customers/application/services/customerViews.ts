import type { CustomerAccount, CustomerLead, IdentityGatewayPort, ProjectsGatewayPort } from '../../domain/ports.js';

export interface CustomerView {
  /** The customer account's id. */
  id: string;
  name: string;
  phone: string;
  city: string | null;
  country: string | null;
  address: string | null;
  contactName: string | null;
  createdAt: Date;
  /** The lead behind them; null for an account none points at. */
  lead: CustomerLead | null;
  owner: { id: string; name: string } | null;
  projects: Array<{
    orderNumber: string | null;
    id: string;
    name: string;
    stage: 'DESIGN' | 'PRODUCTION' | 'SITE' | 'CLOSED';
    createdAt: Date;
  }>;
  lastActivityAt: Date;
}

/** A customer that came from a lead: the lead is always there. */
export type LeadCustomerView = CustomerView & { lead: CustomerLead };

/** Puts a customer's lead, owner and projects together: one query each, whatever the page size. */
export class CustomerViewBuilder {
  constructor(
    private readonly projects: ProjectsGatewayPort,
    private readonly identity: IdentityGatewayPort,
  ) {}

  async build(leads: CustomerLead[]): Promise<LeadCustomerView[]> {
    const views = await this.assemble(
      leads.map((lead) => ({ id: lead.customerId, name: lead.name, phone: lead.phone, createdAt: lead.createdAt })),
      new Map(leads.map((l) => [l.customerId, l])),
    );
    return views as LeadCustomerView[];
  }

  /** Accounts as they are, each with its lead if it has one. */
  async buildForAccounts(accounts: CustomerAccount[], leads: CustomerLead[]): Promise<CustomerView[]> {
    return this.assemble(accounts, new Map(leads.map((l) => [l.customerId, l])));
  }

  private async assemble(accounts: CustomerAccount[], leadOf: Map<string, CustomerLead>): Promise<CustomerView[]> {
    if (accounts.length === 0) return [];
    const [projects, owners] = await Promise.all([
      this.projects.forCustomers(accounts.map((a) => a.id)),
      this.identity.names([
        ...new Set([...leadOf.values()].map((l) => l.assignedToId).filter((x): x is string => !!x)),
      ]),
    ]);
    const ownerById = new Map(owners.map((o) => [o.id, o]));
    return accounts.map((a) => {
      const lead = leadOf.get(a.id) ?? null;
      const mine = projects
        .filter((p) => p.customerId === a.id)
        .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
      const newest = mine[0]?.createdAt;
      const base = lead?.statusChangedAt ?? a.createdAt;
      return {
        id: a.id,
        name: lead?.name ?? a.name,
        phone: lead?.phone ?? a.phone,
        city: lead?.city ?? null,
        country: lead?.country ?? null,
        address: lead?.address ?? null,
        contactName: lead?.contactName ?? null,
        createdAt: lead?.createdAt ?? a.createdAt,
        lead,
        owner: lead?.assignedToId ? (ownerById.get(lead.assignedToId) ?? null) : null,
        projects: mine.map(({ id, name, orderNumber, stage, createdAt }) => ({
          id, name, orderNumber: orderNumber ?? null, stage, createdAt,
        })),
        lastActivityAt: newest && newest > base ? newest : base,
      };
    });
  }
}
