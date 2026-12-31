import {
  CLOSED_LEAD_STATUSES,
  type LeadPriority,
  type LeadProductOfInterest,
  type LeadSource,
  type LeadStatus,
  type LeadTeamPart,
} from '@vastu/contracts';

/** Someone working on the lead (measurer, designer, anyone): sees it and gets its alerts. */
export interface LeadMember {
  userId: string;
  part: LeadTeamPart;
  addedById: string;
  addedAt: Date;
}

export interface Lead {
  id: string;
  name: string;
  /** Normalized phone (10 digits for India, +975/+977 for Bhutan/Nepal), unique across leads. */
  phone: string;
  altPhone: string | null;
  /** More numbers with whose they are. Every number belongs to one lead only. */
  otherPhones: { label: string; phone: string }[];
  email: string | null;
  city: string | null;
  notes: string | null;
  priority: LeadPriority | null;
  coordinates?: { latitude: number; longitude: number } | null;
  address: string | null;
  contactName: string | null;
  /** Two-letter code from the Countries list. */
  country: string;
  productsOfInterest: LeadProductOfInterest[];
  source: LeadSource;
  status: LeadStatus;
  /** Reset on every status change; what "stuck" is measured from. */
  statusChangedAt: Date;
  assignedToId: string | null;
  lostReason: string | null;
  /** The CUSTOMER account created when the lead was first won. */
  customerId: string | null;
  /**
   * Set when an existing customer's lead is started again for a new project; the next win makes
   * that project and clears it. Winning without it never creates a second project.
   */
  newProjectRequested: boolean;
  createdById: string | null;
  /** Start of the latest answered call; an unanswered attempt is not contact. */
  lastContactedAt: Date | null;
  nextFollowUpAt: Date | null;
  nextAction: string | null;
  /** The Estimation team on this lead; they carry over to the project when it is won. */
  estimatorIds: string[];
  /** Their team lead (gets the alerts); one of `estimatorIds`. */
  estimatorLeadId: string | null;
  /** The rest of the team (estimators stay in `estimatorIds`). */
  members: LeadMember[];
  /** When measurement / the estimate is booked (set with those statuses). */
  measurementAt: Date | null;
  estimateAt: Date | null;
  createdAt: Date;
}

/** Fields a new lead may leave out; the repository fills in the empty value. */
type DefaultedLeadKeys =
  | 'newProjectRequested'
  | 'priority'
  | 'address'
  | 'contactName'
  | 'country'
  | 'otherPhones'
  | 'productsOfInterest'
  | 'lastContactedAt'
  | 'nextFollowUpAt'
  | 'nextAction'
  | 'estimatorIds'
  | 'estimatorLeadId'
  | 'members'
  | 'measurementAt'
  | 'estimateAt';
export type NewLead = Omit<Lead, 'id' | 'createdAt' | DefaultedLeadKeys> &
  Partial<Pick<Lead, DefaultedLeadKeys>>;
export type LeadPatch = Partial<Omit<Lead, 'id' | 'createdAt'>>;

/** Not finished (Won/Lost) and unchanged for longer than `days`. */
export function isStuck(
  lead: Pick<Lead, 'status' | 'statusChangedAt'>,
  days: number,
  now: Date,
): boolean {
  if (CLOSED_LEAD_STATUSES.includes(lead.status)) return false;
  return now.getTime() - lead.statusChangedAt.getTime() > days * 86_400_000;
}

export interface LeadListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  status?: LeadStatus | undefined;
  /** Restrict to a set of statuses (e.g. Designer team sees measurement-done onwards). */
  statuses?: readonly LeadStatus[] | undefined;
  /** Only leads somebody owns (leaves out the unassigned ones). */
  hasOwner?: boolean | undefined;
  source?: LeadSource | readonly LeadSource[] | undefined;
  product?: LeadProductOfInterest | readonly LeadProductOfInterest[] | undefined;
  priority?: readonly LeadPriority[] | undefined;
  /** `undefined` = any assignee, `null` = unassigned, string = that user. */
  assignedToId?: string | null | undefined;
  /** Only leads this person estimates. */
  estimatorId?: string | undefined;
  /** Only leads this person is on (owner, estimator, team member)… */
  memberId?: string | undefined;
  /** …or that are in one of these statuses (a department lead's own stages). */
  orStatuses?: LeadStatus[] | undefined;
  /** With `memberId`: also every owned lead that is not Lost or Invalid data. */
  orOwned?: boolean | undefined;
  /** Only leads that have a customer account (the Customers list). */
  customersOnly?: boolean | undefined;
  /** Only leads (not Won/Lost) whose status last changed before this moment. */
  stuckBefore?: Date | undefined;
  /** Hide finished (won, lost, invalid) leads unless a status or a search is given. */
  excludeLost?: boolean | undefined;
  /** Only open leads with a follow-up before this moment, soonest first. */
  followUpBefore?: Date | undefined;
  /** With `followUpBefore`: not earlier than this. */
  followUpFrom?: Date | undefined;
}
