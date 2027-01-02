import type { LeadStatus, RoleName } from '@vastu/contracts';

export interface Actor {
  id: string;
  role: RoleName;
  /** Team leader / department head (ADR-0009 rev. 2). */
  isLead?: boolean | undefined;
}

export interface CustomerLead {
  id: string;
  name: string;
  phone: string;
  city: string | null;
  country: string;
  address: string | null;
  contactName: string | null;
  customerId: string;
  status: LeadStatus;
  statusChangedAt: Date;
  assignedToId: string | null;
  createdAt: Date;
  productsOfInterest: string[];
}

export interface CustomerContact {
  city: string | null;
  contactName?: string | null | undefined;
  country: string;
  address: string | null;
}

export interface NewCustomerLead {
  name: string;
  phone: string;
  city: string | null;
  country?: string | undefined;
  address?: string | null | undefined;
  contactName?: string | null | undefined;
  customerId: string;
}

/** What customers needs from leads (the adapter wraps leads' public contract). */
export interface LeadsGatewayPort {
  list(
    actor: Actor,
    q: { search?: string; type?: string; page: number; pageSize: number },
  ): Promise<{ items: CustomerLead[]; total: number }>;
  find(actor: Actor, customerId: string): Promise<CustomerLead>;
  add(
    actor: Actor,
    input: NewCustomerLead,
  ): Promise<{ lead: CustomerLead; outcome: 'created' | 'linked' | 'existing' }>;
  startNewProject(actor: Actor, customerId: string): Promise<CustomerLead>;
  updateContact(actor: Actor, customerId: string, contact: CustomerContact): Promise<CustomerLead>;
  /** The customer accounts tagged with this product type. */
  idsByProduct(type: string): Promise<string[]>;
  /** The leads behind these customer accounts, whoever may see them. */
  forCustomers(customerIds: string[]): Promise<CustomerLead[]>;
}

export interface CustomerAccount {
  id: string;
  name: string;
  phone: string;
  createdAt: Date;
}

export interface ProjectSummary {
  orderNumber?: string | null;
  id: string;
  name: string;
  customerId: string;
  stage: 'DESIGN' | 'PRODUCTION' | 'SITE' | 'CLOSED';
  createdAt: Date;
}

export interface ProjectsGatewayPort {
  forCustomers(customerIds: string[]): Promise<ProjectSummary[]>;
}

export interface IdentityGatewayPort {
  /** Find-or-create the CUSTOMER account for a phone. Throws CONFLICT when the phone is a staff account. */
  ensureCustomer(input: { name: string; phone: string }): Promise<{ id: string }>;
  names(ids: string[]): Promise<Array<{ id: string; name: string }>>;
  accountsPage(q: { search?: string; ids?: string[]; page: number; pageSize: number }): Promise<{ items: CustomerAccount[]; total: number }>;
  account(id: string): Promise<CustomerAccount | null>;
  deleteCustomer(id: string): Promise<boolean>;
}

export interface Billing {
  billingName: string | null;
  gstin: string | null;
  address: string | null;
  state: string | null;
  pincode: string | null;
}

export interface BillingRepositoryPort {
  find(customerId: string): Promise<(Billing & { updatedAt: Date }) | null>;
  save(customerId: string, billing: Billing, by: string, at: Date): Promise<void>;
}
