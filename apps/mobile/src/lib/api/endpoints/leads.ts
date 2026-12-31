import type {
  AddLeadMemberBodyDto,
  AssignLeadBodyDto,
  UpdateLeadBodyDto,
  CallDto,
  ChangeLeadStatusBodyDto,
  CompleteLeadDesignBodyDto,
  CreateLeadBodyDto,
  LeadActivityDto,
  LeadDesignDto,
  LeadDto,
  LeadPriority,
  AssignOptionsDto,
  LeadProductOfInterest,
  LeadSource,
  LeadStatus,
  LeadTeamCandidateDto,
  LeadTeamPart,
  LeadWorkKind,
  PaginatedDto,
  RecordCallBodyDto,
  RecordVisitBodyDto,
  UploadTicketDto,
  VisitDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export const LEADS_PAGE_SIZE = 20;

export type LeadsQuery = {
  page: number;
  pageSize?: number;
  search?: string;
  status?: LeadStatus;
  product?: LeadProductOfInterest | readonly LeadProductOfInterest[];
  stuck?: boolean;
  excludeLost?: boolean;
  source?: LeadSource | readonly LeadSource[];
  followUpDue?: boolean;
  assignedTo?: string;
  priority?: readonly LeadPriority[];
  followUp?: 'OVERDUE' | 'TODAY' | 'WEEK';
};

function qs(params: Record<string, string | number | undefined>) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

const leadHeaders = { 'X-Lead-View': 'contacts-v1' };
export const listLeads = (q: LeadsQuery, signal?: AbortSignal) =>
  request<PaginatedDto<LeadDto>>(
    'GET',
    `/leads${qs({
      page: q.page,
      pageSize: q.pageSize ?? LEADS_PAGE_SIZE,
      search: q.search,
      status: q.status,
      product:
        q.product === undefined
          ? undefined
          : typeof q.product === 'string'
            ? q.product
            : q.product.length > 0
              ? q.product.join(',')
              : undefined,
      stuck: q.stuck === undefined ? undefined : String(q.stuck),
      excludeLost: q.excludeLost === undefined ? undefined : String(q.excludeLost),
      source:
        q.source === undefined
          ? undefined
          : typeof q.source === 'string'
            ? q.source
            : q.source.length > 0
              ? q.source.join(',')
              : undefined,
      followUpDue: q.followUpDue === undefined ? undefined : String(q.followUpDue),
      assignedTo: q.assignedTo,
      priority: q.priority?.join(',') || undefined,
      followUp: q.followUp,
    })}`,
    undefined,
    { signal, headers: leadHeaders },
  );

export const getLead = (id: string, signal?: AbortSignal) =>
  request<LeadDto>('GET', `/leads/${encodeURIComponent(id)}`, undefined, { signal, headers: leadHeaders });

export const getLeadTimeline = (id: string, signal?: AbortSignal) =>
  request<LeadActivityDto[]>('GET', `/leads/${encodeURIComponent(id)}/timeline`, undefined, { signal });

export const createLead = (body: CreateLeadBodyDto) =>
  request<LeadDto>('POST', '/leads', body);

export const changeLeadStatus = (id: string, body: ChangeLeadStatusBodyDto) =>
  request<LeadDto>('POST', `/leads/${encodeURIComponent(id)}/status`, body);

/** Active people who can do a part (OTHER: anyone on staff). */
export const listTeamCandidates = (id: string, part: LeadTeamPart, signal?: AbortSignal) =>
  request<LeadTeamCandidateDto[]>(
    'GET',
    `/leads/${encodeURIComponent(id)}/team/candidates?part=${part}`,
    undefined,
    { signal },
  );

export const addLeadMember = (id: string, body: AddLeadMemberBodyDto) =>
  request<LeadDto>('POST', `/leads/${encodeURIComponent(id)}/team`, body);

export const removeLeadMember = (id: string, userId: string) =>
  request<LeadDto>(
    'DELETE',
    `/leads/${encodeURIComponent(id)}/team/${encodeURIComponent(userId)}`,
  );

const work = (id: string, kind: LeadWorkKind) => `/leads/${encodeURIComponent(id)}/work/${kind}`;

export const listLeadWork = (id: string, kind: LeadWorkKind, signal?: AbortSignal, deleted = false) =>
  request<LeadDesignDto[]>('GET', work(id, kind) + (deleted ? '?deleted=true' : ''), undefined, { signal });

export const setMeasurementDeleted = (
  leadId: string,
  body: { id: string; deleted: boolean },
  kind: LeadWorkKind = 'MEASUREMENT',
) => request('POST', `${work(leadId, kind)}/deletion`, body);

export const signLeadWork = (id: string, kind: LeadWorkKind) =>
  request<UploadTicketDto>('POST', `${work(id, kind)}/media-upload/sign`, {});

export const addLeadWork = (id: string, kind: LeadWorkKind, body: CompleteLeadDesignBodyDto) =>
  request<LeadDesignDto>('POST', work(id, kind), body);

export const recordCall = (id: string, body: RecordCallBodyDto) =>
  request<CallDto>('POST', `/leads/${encodeURIComponent(id)}/calls`, body);

export const listCalls = (id: string, signal?: AbortSignal) =>
  request<CallDto[]>('GET', `/leads/${encodeURIComponent(id)}/calls`, undefined, { signal });

export const recordVisit = (id: string, body: RecordVisitBodyDto) =>
  request<VisitDto>('POST', `/leads/${encodeURIComponent(id)}/visits`, body);

export const listVisits = (id: string, signal?: AbortSignal) =>
  request<VisitDto[]>('GET', `/leads/${encodeURIComponent(id)}/visits`, undefined, { signal });

export const updateLead = (id: string, body: UpdateLeadBodyDto) =>
  request<LeadDto>('PATCH', `/leads/${encodeURIComponent(id)}`, body);

export const assignLead = (id: string, body: AssignLeadBodyDto) =>
  request<LeadDto>('POST', `/leads/${encodeURIComponent(id)}/assign`, body);

/** One-time ticket to upload visit photos and videos for this lead. */
export const signVisitMedia = (id: string) =>
  request<UploadTicketDto>('POST', `/leads/${encodeURIComponent(id)}/visits/media-upload/sign`, {});


/** Who a lead can be given to (Admin and Sales leader). */
export const getAssignOptions = (signal?: AbortSignal) =>
  request<AssignOptionsDto>('GET', '/leads/assign-options', undefined, { signal });
