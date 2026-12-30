import { leadProposalPages } from '@vastu/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddLeadMemberBodyDto,
  ChangeLeadStatusBodyDto,
  CompleteLeadDesignBodyDto,
  CreateLeadBodyDto,
  LeadDto,
  LeadProductOfInterest,
  LeadSource,
  LeadTeamPart,
  LeadWorkKind,
  RecordCallBodyDto,
  RecordVisitBodyDto,
  UpdateLeadBodyDto,
} from '@vastu/contracts';
import {
  addLeadMember,
  addLeadWork,
  assignLead,
  createLead,
  getLead,
  getLeadTimeline,
  listCalls,
  listLeads,
  listLeadWork,
  setMeasurementDeleted,
  listTeamCandidates,
  listVisits,
  getAssignOptions,
  type LeadsQuery,
  removeLeadMember,
  updateLead,
} from '@/lib/api/endpoints/leads';
import { listProposals } from '@/lib/api/endpoints/proposals';
import { NetworkError } from '@/lib/api/client';
import { enqueueOutbox, usePendingOutbox, type OutboxItem } from '@/offline';

/** Outbox entity key for everything queued against one lead (replayed in order). */
export const leadKey = (id: string) => `lead:${id}`;

/** Pending (unsynced) outbox rows for a lead; pass `type` prefixes to narrow. */
export function usePendingForLead(id: string, ...types: string[]): OutboxItem[] {
  return usePendingOutbox((i) => i.entityKey === leadKey(id) && (types.length === 0 || types.includes(i.type)));
}

export const useLeadsList = (
  search: string,
  status?: LeadDto['status'],
  stuck?: boolean,
  product?: LeadProductOfInterest | readonly LeadProductOfInterest[],
  excludeLost?: boolean,
  source?: LeadSource | readonly LeadSource[],
  followUpDue?: boolean,
  more: Pick<LeadsQuery, 'priority' | 'followUp' | 'assignedTo'> = {},
) =>
  useInfiniteQuery({
    queryKey: ['leads', 'list', { search, status, stuck, product, excludeLost, source, followUpDue, ...more }],
    queryFn: ({ pageParam, signal }) =>
      listLeads(
        { page: pageParam, search: search || undefined, status, stuck, product, excludeLost, source, followUpDue, ...more },
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (d) => {
      // Rows shift between pages: de-dupe by id.
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((l) => !seen.has(l.id) && seen.add(l.id));
    },
  });

/** Header totals, independent of the search and filters (except whether lost leads are shown). */
export const useLeadCount = (query: { stuck?: boolean; followUpDue?: boolean; excludeLost?: boolean }) =>
  useQuery({
    queryKey: ['leads', 'count', query],
    queryFn: ({ signal }) => listLeads({ page: 1, pageSize: 1, ...query }, signal),
    select: (d) => d.total,
  });

export const useLeadDetail = (id: string) =>
  useQuery({ queryKey: ['leads', 'detail', id], queryFn: ({ signal }) => getLead(id, signal) });

export const useLeadTimeline = (id: string) =>
  useQuery({ queryKey: ['leads', 'timeline', id], queryFn: ({ signal }) => getLeadTimeline(id, signal) });


export const useLeadProposals = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['proposals', 'by-lead', id],
    queryFn: ({ signal }) => leadProposalPages(page => listProposals({ page, leadId: id }, signal)),
    enabled,
  });

/** Admin and Sales leader only; the server refuses others. */
export const useAssignOptions = (enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'assign-options'],
    queryFn: ({ signal }) => getAssignOptions(signal),
    enabled,
    staleTime: 5 * 60_000,
  });

/**
 * Add a lead. Online it goes straight to the API (so the caller can open the new lead and a 409
 * surfaces its `existingLeadId`); with no connection it is queued as `lead.create` and
 * `queued` is true. A 409 on a later replay is reported by the outbox drop alert.
 */
export function useCreateLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateLeadBodyDto): Promise<{ lead?: LeadDto; queued: boolean }> => {
      try {
        return { lead: await createLead(body), queued: false };
      } catch (e) {
        if (!(e instanceof NetworkError)) throw e;
        await enqueueOutbox({ type: 'lead.create', entityKey: `lead-new:${body.phone}`, payload: { body } });
        return { queued: true };
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

/** Queue a status change (optimistic on the detail cache; replayed in order per lead). */
export function useChangeLeadStatus(id: string) {
  const qc = useQueryClient();
  return useMutation({
    // It only writes to the outbox, so it must run with no connection too.
    networkMode: 'always',
    mutationFn: async (input: LeadDto['status'] | ChangeLeadStatusBodyDto) => {
      const body = typeof input === 'string' ? { status: input } : input;
      // A repeat of the same status, or one with a note, would be logged twice if sent again.
      const current = qc.getQueryData<LeadDto>(['leads', 'detail', id])?.status;
      const once = body.status === current || !!body.note || !!body.measurerId;
      await enqueueOutbox({
        type: once ? 'lead.status.once' : 'lead.status',
        entityKey: leadKey(id),
        payload: { leadId: id, body },
      });
      return body;
    },
    onSuccess: (body) => {
      const at = body.scheduledAt?.toISOString();
      qc.setQueryData<LeadDto>(['leads', 'detail', id], (old) => {
        // Moving on from Follow-up finishes it, as on the server.
        const movedOn = !!old && body.status !== 'FOLLOW_UP' && body.status !== old.status;
        return old
          ? {
              ...old,
              status: body.status,
              isStuck: false,
              lostReason: body.lostReason ?? old.lostReason,
              nextFollowUpAt: movedOn
                ? null
                : (body.followUpAt?.toISOString() ?? old.nextFollowUpAt),
              nextAction: movedOn ? null : (body.nextAction ?? old.nextAction),
              measurementAt:
                body.status === 'MEASUREMENT_SCHEDULED' ? (at ?? null) : old.measurementAt,
              estimateAt:
                body.status === 'DESIGN_ESTIMATE_SCHEDULED' ? (at ?? null) : old.estimateAt,
            }
          : old;
      });
    },
  });
}

/** People who can do a part, measurement people first. A refusal is final, so no retries. */
export const useTeamCandidates = (id: string, part: LeadTeamPart) =>
  useQuery({
    queryKey: ['leads', 'team-candidates', id, part],
    queryFn: ({ signal }) => listTeamCandidates(id, part, signal),
    select: (people) =>
      [...people].sort((a, b) => Number(b.role === 'MEASUREMENT') - Number(a.role === 'MEASUREMENT')),
    retry: false,
  });

/** Online only: the server decides who may change a team. */
export function useTeamChange(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { add: AddLeadMemberBodyDto } | { remove: string }) =>
      'add' in v ? addLeadMember(id, v.add) : removeLeadMember(id, v.remove),
    networkMode: 'always',
    onSuccess: (lead) => {
      qc.setQueryData(['leads', 'detail', id], lead);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
    },
  });
}

export const useLeadCalls = (id: string, enabled = true) =>
  useQuery({ queryKey: ['leads', 'calls', id], queryFn: ({ signal }) => listCalls(id, signal), enabled });

export const useLeadVisits = (id: string, enabled = true) =>
  useQuery({ queryKey: ['leads', 'visits', id], queryFn: ({ signal }) => listVisits(id, signal), enabled });

export const useLeadWork = (id: string, kind: LeadWorkKind, deleted = false) =>
  useQuery({
    queryKey: ['leads', 'work', id, kind, deleted],
    queryFn: ({ signal }) => listLeadWork(id, kind, signal, deleted),
  });

export function useMeasurementDeletion(leadId: string, kind: LeadWorkKind = 'MEASUREMENT') {
  const qc = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: (body: { id: string; deleted: boolean }) => setMeasurementDeleted(leadId, body, kind),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', 'work', leadId, kind] }),
  });
}

/** A new entry can move the lead's status, so the whole lead is fetched again. */
export function useAddLeadWork(id: string, kind: LeadWorkKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CompleteLeadDesignBodyDto) => addLeadWork(id, kind, body),
    networkMode: 'always',
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['leads'] });
    },
  });
}

/** Queue a call log. Safe to replay: the API dedupes on startedAt. */
export function useRecordCall(id: string) {
  return useMutation({
    mutationFn: (body: Omit<RecordCallBodyDto, 'startedAt'> & { startedAt: Date }) =>
      enqueueOutbox({
        type: 'call.record',
        entityKey: leadKey(id),
        payload: { leadId: id, body: { ...body, startedAt: body.startedAt.toISOString() } },
        capturedAt: body.startedAt.getTime(),
      }),
  });
}

/** Queue a visit with its captured time. NOT idempotent: the outbox never auto-retries it on an ambiguous failure. */
export function useRecordVisit(id: string) {
  return useMutation({
    mutationFn: (body: Omit<RecordVisitBodyDto, 'at'> & { at: Date }) =>
      enqueueOutbox({
        type: 'visit.log',
        entityKey: leadKey(id),
        payload: { leadId: id, body: { ...body, at: body.at.toISOString() } },
        capturedAt: body.at.getTime(),
      }),
    retry: false,
  });
}

function useLeadWrite<V>(id: string, fn: (v: V) => Promise<LeadDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (lead) => {
      qc.setQueryData(['leads', 'detail', id], lead);
      void qc.invalidateQueries({ queryKey: ['leads', 'list'] });
      void qc.invalidateQueries({ queryKey: ['leads', 'count'] });
      void qc.invalidateQueries({ queryKey: ['leads', 'timeline', id] });
    },
  });
}

export const useUpdateLead = (id: string) => useLeadWrite<UpdateLeadBodyDto>(id, (b) => updateLead(id, b));
/** ADMIN only. `null` unassigns. */
export const useAssignLead = (id: string) =>
  useLeadWrite<string | null>(id, (userId) => assignLead(id, { userId }));
