import type { UserLeadWork } from './domain/insights.port.js';
import type {
  AssignLeadBodyDto,
  CallDto,
  ChangeLeadStatusBodyDto,
  CreateLeadBodyDto,
  LeadActivityDto,
  LeadDto,
  LeadStatus,
  ListLeadsQueryDto,
  RecordCallBodyDto,
  RoleName,
  UpdateLeadBodyDto,
} from '@vastu/contracts';
import type { CustomerLead } from './application/usecases/customerLeads.usecase.js';
import type { OperationOptions } from '@/shared/idempotency/operationIdempotency.js';

export type { CustomerLead } from './application/usecases/customerLeads.usecase.js';

export interface LeadState {
  id: string;
  name: string;
  status: LeadStatus;
  statusChangedAt: Date;
  assignedToId: string | null;
}

export interface LeadJourneyEntry {
  id: string;
  type: string;
  at: Date;
  byUserId: string | null;
  byName: string | null;
  data: Record<string, unknown>;
}

/** How many leads are in each status, and how many were created in a period. */
export interface LeadDashboardCounts {
  byStatus: Record<LeadStatus, number>;
  createdInRange: number;
}

export type { UserLeadWork } from './domain/insights.port.js';

export interface LeadUserActivity {
  userId: string;
  actions: number;
  leadsHandled: number;
  firstAt: Date;
  lastAt: Date;
}

export interface LeadActor {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

export interface LeadForProposal {
  id: string;
  name: string;
  phone: string;
  customerId: string | null;
  city: string | null;
  assignedToId: string | null;
  productsOfInterest: string[];
}

export interface LeadContactRecord {
  id: string;
  name: string;
  phone: string;
  altPhone: string | null;
  otherPhones?: { label: string; phone: string }[] | undefined;
  assignedToId: string | null;
  assignedToName?: string | null | undefined;
  /** Everyone working on the lead: owner, estimators and team. */
  teamIds?: string[] | undefined;
  customerId: string | null;
}

/** Whose leads to take numbers from: one person, nobody (`null`), anybody (`ownedOnly`) or all. */
export interface ContactPhoneFilter {
  ownerId?: string | null | undefined;
  ownedOnly?: boolean | undefined;
}

/**
 * The only thing another module may import from `leads/`. Deliberately small: add to it when a
 * real consumer needs something.
 */
export interface LeadsPublicContract {
  /** Calls, answered calls and talk time per employee over `[from, to)` — dashboard performance. */
  callStats(
    from: Date,
    to: Date,
  ): Promise<Array<{ userId: string; calls: number; answered: number; talkSeconds: number }>>;

  /** What each person sent, visited and uploaded in `[from, to)`, for the daily report. */
  recentStaffActions(actor: LeadActor, userId: string, from: Date, to: Date): Promise<Array<{
    leadName: string; type: string; at: Date;
  }>>;
  dailyWork(from: Date, to: Date): Promise<UserLeadWork[]>;

  /** Read-only, for the dashboard: leads per status and how many were created in `[from, to)`. */
  dashboardCounts(from: Date, to: Date): Promise<LeadDashboardCounts>;
  /** Read-only, for the dashboard: what each person did on leads in `[from, to)`. */
  activitySummary(from: Date, to: Date): Promise<LeadUserActivity[]>;
  /** Ids of leads not yet Won/Lost (newest first, at most `limit`) — to value the pipeline. */
  openLeadIds(limit: number): Promise<string[]>;
  /** Ids of leads won (status last changed) in `[from, to)`, at most `limit`. */
  wonLeadIds(from: Date, to: Date, limit: number): Promise<string[]>;
  /** Leads won in `[from, to)` with their assignee, at most `limit` — per-person sales. */
  wonLeads(
    from: Date,
    to: Date,
    limit: number,
  ): Promise<Array<{ leadId: string; assignedToId: string | null }>>;
  /** Current status/assignee of these leads (unknown ids are absent). For reminders. */
  ownedLeadIds(ownerIds: string[], restrictTo?: string[]): Promise<string[]>;
  getLeadStates(ids: string[]): Promise<LeadState[]>;
  /**
   * Open leads (never Won/Lost) whose status last changed between `after` and `before`, minus
   * `excludeStatuses`; oldest first, at most `limit`. For the stagnant-lead reminder.
   */
  findStuckLeads(query: {
    before: Date;
    after: Date;
    excludeStatuses: LeadStatus[];
    limit: number;
  }): Promise<LeadState[]>;

  /** Measurements taken on the lead, newest first. No access check: the caller has done it. */
  measurementsOfLead(leadId: string): Promise<
    Array<{
      id: string;
      note: string | null;
      userId: string;
      at: Date;
      files: Array<{ publicId: string; fileName: string; resourceType: 'image' | 'raw' | 'video' }>;
    }>
  >;

  /** Every file of the lead's measurement, design and estimate entries. No access check. */
  workFilesOfLead(leadId: string): Promise<
    Array<{
      kind: 'MEASUREMENT' | 'DESIGN' | 'ESTIMATE';
      publicId: string;
      fileName: string;
      mediaKind: 'IMAGE' | 'VIDEO' | 'FILE';
      resourceType: 'image' | 'raw';
      format: string | null;
      bytes: number | null;
    }>
  >;

  /** Only active final estimate files accessible to this actor. */
  getFinalEstimate(actor: LeadActor, leadId: string, id: string): Promise<import('./domain/design.entity.js').LeadDesignMedia[]>;
  /** The lead if `actor` may access it; otherwise throws NOT FOUND. */
  getLeadForProposal(actor: LeadActor, leadId: string): Promise<LeadForProposal>;
  /** Logs a sent proposal on the timeline and moves the lead to PROPOSAL_SENT (unless Won/Lost). */
  /** A brochure (`kind` BROCHURE) moves the lead to BROCHURE_SENT, a proposal to PROPOSAL_SENT. */
  recordProposalSent(
    actor: LeadActor,
    leadId: string,
    info: { number: string; kind?: 'BROCHURE' | 'FILES' },
  ): Promise<void>;
  /** Logs that the customer opened the proposal (no actor: it happened on the public page). */
  recordProposalSeen(
    leadId: string,
    info: { number: string; kind?: 'BROCHURE' | 'FILES' },
  ): Promise<void>;

  /** A project was created or closed for this lead: adds it to the lead's timeline. */
  recordProjectEvent(
    leadId: string,
    event: {
      type: 'PROJECT_CREATED' | 'PROJECT_CLOSED';
      projectName: string;
      byUserId: string | null;
    },
  ): Promise<void>;
  /** The lead's story, oldest first, if `actor` may access the lead; otherwise NOT FOUND. */
  getLeadJourney(actor: LeadActor, leadId: string): Promise<LeadJourneyEntry[]>;

  /** The Customers list: leads that have an account, within what `actor` may see. */
  listCustomerLeads(
    actor: LeadActor,
    query: { search?: string; type?: string; page: number; pageSize: number },
  ): Promise<{ items: CustomerLead[]; total: number }>;
  /** The customer accounts whose lead is interested in this product type. */
  customerIdsByProduct(type: string): Promise<string[]>;
  /** Which of these customer accounts have a lead behind them. */
  customerIdsWithLead(customerIds: string[]): Promise<string[]>;
  /** The leads behind these customer accounts (all of them: the caller decides who sees what). */
  findCustomerLeads(customerIds: string[]): Promise<CustomerLead[]>;
  /** The lead behind a customer account, or NOT FOUND when `actor` may not see it. */
  findCustomerLead(actor: LeadActor, customerId: string): Promise<CustomerLead>;
  /** A customer added by hand or imported: creates or links their lead (see AddCustomerLeadUseCase). */
  addCustomerLead(
    actor: LeadActor,
    input: {
      name: string;
      phone: string;
      city: string | null;
      country?: string | undefined;
      address?: string | null | undefined;
      contactName?: string | null | undefined;
      customerId: string;
    },
  ): Promise<{ lead: CustomerLead; outcome: 'created' | 'linked' | 'existing' }>;
  /** Where the customer is, kept on their lead. NOT FOUND when `actor` may not see them. */
  updateCustomerContact(
    actor: LeadActor,
    customerId: string,
    contact: { city: string | null; country: string; address: string | null; contactName?: string | null | undefined },
  ): Promise<CustomerLead>;
  /** Puts an existing customer's lead back into the pipeline for a new project. */
  startNewProject(actor: LeadActor, customerId: string): Promise<CustomerLead>;
  /** Open leads with a follow-up in `(after, before)`, for the 9 am reminder. */
  findFollowUpsDue(window: { before: Date; after: Date; limit: number }): Promise<
    Array<{
      id: string;
      name: string;
      nextFollowUpAt: Date;
      nextAction: string | null;
      assignedToId: string | null;
    }>
  >;
  /** The lead's Estimation team, to carry onto the project when it is won. */
  estimatorsOf(leadId: string): Promise<{ userIds: string[]; leadId: string | null }>;
  /** Everyone on the lead's team besides the owner: estimators and members. */
  teamOf(leadId: string): Promise<string[]>;
  /** Leads holding any of these normalized numbers, in any field (for WhatsApp inbox ownership). */
  findContactsByPhones(phones: string[]): Promise<LeadContactRecord[]>;
  /** Every number of the leads matching the filter. */
  findContactPhones(filter: ContactPhoneFilter): Promise<string[]>;
  /** Ids of up to 500 leads visible to `actor` under live lead scope rules. */
  listAccessibleIds(actor: LeadActor): Promise<string[]>;

  searchLeads(
    actor: LeadActor,
    query: ListLeadsQueryDto,
  ): Promise<{ items: LeadDto[]; total: number }>;
  getLead(actor: LeadActor, leadId: string): Promise<LeadDto>;
  createLead(actor: LeadActor, body: CreateLeadBodyDto, opts?: OperationOptions): Promise<LeadDto>;
  updateLead(
    actor: LeadActor,
    leadId: string,
    body: UpdateLeadBodyDto,
    opts?: OperationOptions,
  ): Promise<LeadDto>;
  assignLead(
    actor: LeadActor,
    leadId: string,
    body: AssignLeadBodyDto,
    opts?: OperationOptions,
  ): Promise<LeadDto>;
  changeLeadStatus(
    actor: LeadActor,
    leadId: string,
    body: ChangeLeadStatusBodyDto,
    opts?: OperationOptions,
  ): Promise<LeadDto>;
  recordCall(
    actor: LeadActor,
    leadId: string,
    body: RecordCallBodyDto,
    opts?: OperationOptions,
  ): Promise<CallDto>;
  getLeadTimeline(actor: LeadActor, leadId: string): Promise<LeadActivityDto[]>;
}
