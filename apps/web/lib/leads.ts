import {
  LEAD_SOURCES,
  LEAD_PRIORITIES,
  CLOSED_LEAD_STATUSES,
  LEAD_STATUSES,
  type LeadPriority,
  formatDisplayPhone,
  toE164Phone,
  toWaDigits,
  type LeadSource,
  type LeadStatus,
  type LeadWorkKind,
  type RoleName,
  type VisitPurpose,
} from '@vastu/contracts';

export const PRIORITY_LABEL: Record<LeadPriority, string> = {
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

export const SOURCE_LABEL: Record<LeadSource, string> = {
  WEBSITE: 'Website',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  JUSTDIAL: 'Justdial',
  WALK_IN: 'Walk-in',
  REFERRAL: 'Referral',
  EXISTING_CUSTOMER: 'Existing customer',
  OTHER: 'Other',
};

export const STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  INVALID_DATA: 'Invalid data',
  BROCHURE_SENT: 'Brochure sent',
  VISIT: 'Visit',
  MEASUREMENT_SCHEDULED: 'Measurement scheduled',
  MEASUREMENT_DONE: 'Measurement done',
  DESIGN_IN_PROGRESS: 'Design in progress',
  DESIGN_DONE: 'Design done',
  DESIGN_ESTIMATE_SCHEDULED: 'Estimate scheduled',
  DESIGN_ESTIMATE_DONE: 'Estimate done',
  PROPOSAL_SENT: 'Proposal sent',
  FOLLOW_UP: 'Follow-up',
  WON: 'Won',
  LOST: 'Lost',
};

/** What the signed-in role may do on leads. Cosmetic: the API is the real gate. */
export const VISIT_PURPOSE_LABEL: Record<VisitPurpose, string> = {
  MEASUREMENT: 'Measurement',
  SITE: 'Site visit',
  FOLLOW_UP: 'Follow-up',
  OTHER: 'Other',
};

/** The statuses a role may set (the API checks the same list). */
export function statusesFor(role: RoleName | undefined): readonly LeadStatus[] {
  switch (role) {
    case 'DESIGNER':
      return [
        'MEASUREMENT_SCHEDULED',
        'MEASUREMENT_DONE',
        'DESIGN_IN_PROGRESS',
        'DESIGN_DONE',
        'DESIGN_ESTIMATE_SCHEDULED',
        'DESIGN_ESTIMATE_DONE',
      ];
    case 'ESTIMATION':
      return ['DESIGN_DONE', 'DESIGN_ESTIMATE_SCHEDULED', 'DESIGN_ESTIMATE_DONE'];
    case 'MEASUREMENT':
      return ['MEASUREMENT_SCHEDULED', 'MEASUREMENT_DONE'];
    default:
      return LEAD_STATUSES;
  }
}

/** The department of each kind of entry; Sales and Admin may add and finalise them too. */
export const WORK_ROLE: Record<LeadWorkKind, RoleName> = {
  MEASUREMENT: 'MEASUREMENT',
  DESIGN: 'DESIGNER',
  ESTIMATE: 'ESTIMATION',
};
export const canAddWork = (role: RoleName | undefined, kind: LeadWorkKind) =>
  (kind === 'MEASUREMENT' && !!role && role !== 'DESIGNER' && role !== 'WORKER' && role !== 'CUSTOMER') ||
  role === 'ADMIN' || role === 'SALES' || role === WORK_ROLE[kind];
export const canFinalWork = (
  role: RoleName | undefined,
  isLead: boolean | undefined,
  kind: LeadWorkKind,
  /** Is this the lead's sales person? */
  isOwner = false,
) =>
  role === 'ADMIN' ||
  (role === 'SALES' && (!!isLead || isOwner)) ||
  (role === WORK_ROLE[kind] && !!isLead);

export function leadPermissions(role: RoleName | undefined, isLead = false) {
  return {
    add: role === 'ADMIN' || role === 'SALES' || role === 'OFFICE',
    edit: role === 'ADMIN' || role === 'SALES',
    changeStatus:
      role === 'ADMIN' ||
      role === 'SALES' ||
      role === 'ESTIMATION',
    /** Only Admin and Sales leaders hand leads out (one by one or in bulk) and see the unassigned ones. */
    assign: role === 'ADMIN' || (role === 'SALES' && isLead),
    /** Office has no access to proposals. */
    sendProposal: role === 'ADMIN' || role === 'SALES',
    filterByAssignee: role === 'ADMIN',
    /** Sales only see their own leads, so the "assigned to" filter makes no sense for them. */
    importCsv: role === 'ADMIN' || role === 'OFFICE',
    /** The design team lead & Admin upload design deliverables and mark the design done. */
    completeDesign: role === 'ADMIN' || (role === 'DESIGNER' && isLead),
    /** Everyone who can open the lead sees its visits; logging needs the "Visits" permission. */
    viewVisits: role !== undefined && role !== 'CUSTOMER' && role !== 'MEASUREMENT' && role !== 'DESIGNER',
  };
}

/** Admin, the Sales leader or the Estimation head put estimators on a lead (the API checks). */
export const canSetEstimators = (role: RoleName | undefined, isLead: boolean | undefined) =>
  role === 'ADMIN' || (!!isLead && (role === 'SALES' || role === 'ESTIMATION'));

export const FOLLOW_UP_FILTERS = ['OVERDUE', 'TODAY', 'WEEK'] as const;
export type FollowUpFilter = (typeof FOLLOW_UP_FILTERS)[number];
export const FOLLOW_UP_FILTER_LABEL: Record<FollowUpFilter, string> = {
  OVERDUE: 'Overdue',
  TODAY: 'Due today',
  WEEK: 'Next 7 days',
};

/** The local day (YYYY-MM-DD) of an instant. */
export const localDay = (d: Date | string) => new Date(d).toLocaleDateString('en-CA');

/** A finished lead has nothing left to follow up. */
export const followUpOf = (lead: { status: LeadStatus; nextFollowUpAt: string | null }) =>
  CLOSED_LEAD_STATUSES.includes(lead.status) ? null : lead.nextFollowUpAt;

export function followUpDue(iso: string, now = new Date()): 'overdue' | 'today' | 'later' {
  const day = localDay(iso);
  const today = localDay(now);
  return day < today ? 'overdue' : day === today ? 'today' : 'later';
}

export interface LeadFilters {
  search: string;
  /** Empty means all. Several can be picked at once. */
  status: LeadStatus[];
  source: LeadSource[];
  product: string[];
  priority: LeadPriority[];
  /** `me`, `unassigned`, or a user id. */
  assignedTo: string | null;
  stuck: boolean;
  followUp: FollowUpFilter | null;
  showLost: boolean;
  page: number;
  view: 'table' | 'board';
}

export const DEFAULT_FILTERS: LeadFilters = {
  search: '',
  status: [],
  source: [],
  product: [],
  priority: [],
  assignedTo: null,
  stuck: false,
  followUp: null,
  showLost: false,
  page: 1,
  view: 'table',
};

/** `a,b` in the URL → the known values only. */
const manyOf = <T extends string>(list: readonly T[] | null, v: string | null): T[] =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is T => s !== '' && (list === null || (list as readonly string[]).includes(s)));

/** URL → filters. Anything unrecognised falls back to the default, so a hand-edited URL never breaks the page. */
export function parseFilters(params: { get(name: string): string | null }): LeadFilters {
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    search: (params.get('q') ?? '').trim(),
    status: manyOf(LEAD_STATUSES, params.get('status')),
    source: manyOf(LEAD_SOURCES, params.get('source')),
    product: manyOf<string>(null, params.get('product')),
    priority: manyOf(LEAD_PRIORITIES, params.get('priority')),
    assignedTo: params.get('assigned') || null,
    stuck: params.get('stuck') === '1',
    followUp: FOLLOW_UP_FILTERS.find((x) => x === params.get('follow')) ?? null,
    showLost: params.get('lost') === '1',
    page: Number.isFinite(page) && page >= 1 ? page : 1,
    view: params.get('view') === 'board' ? 'board' : 'table',
  };
}

/** Filters → query string (defaults omitted, so the plain list has a clean `/leads` URL). */
export function filtersToSearch(f: LeadFilters): string {
  const p = new URLSearchParams();
  if (f.search) p.set('q', f.search);
  if (f.status.length > 0) p.set('status', f.status.join(','));
  if (f.source.length > 0) p.set('source', f.source.join(','));
  if (f.product.length > 0) p.set('product', f.product.join(','));
  if (f.priority.length > 0) p.set('priority', f.priority.join(','));
  if (f.assignedTo) p.set('assigned', f.assignedTo);
  if (f.stuck) p.set('stuck', '1');
  if (f.followUp) p.set('follow', f.followUp);
  if (f.showLost) p.set('lost', '1');
  if (f.page > 1) p.set('page', String(f.page));
  if (f.view === 'board') p.set('view', 'board');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** `https://wa.me/<country><local>`: supports India (+91), Bhutan (+975), Nepal (+977). */
export const whatsappUrl = (phone: string): string => `https://wa.me/${toWaDigits(phone)}`;
export const telUrl = (phone: string): string => `tel:${toE164Phone(phone)}`;

/** `98765 43210` for India; `+975 1712 3456` / `+977 98412 34567` for Bhutan & Nepal. */
export function formatPhone(phone: string): string {
  return phone ? formatDisplayPhone(phone) : 'No number';
}

/** The row's inline actions, in order: what this person may do to this lead. */
export function leadRowActions(
  can: ReturnType<typeof leadPermissions>,
  status: LeadStatus,
): Array<'status' | 'assign' | 'proposal'> {
  return [
    ...(can.changeStatus && status !== 'WON' ? (['status'] as const) : []),
    ...(can.assign ? (['assign'] as const) : []),
    ...(can.sendProposal ? (['proposal'] as const) : []),
  ];
}
