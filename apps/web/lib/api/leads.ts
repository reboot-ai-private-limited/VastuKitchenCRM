'use client';

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AssignOptionsDto,
  BulkAssignLeadsBodyDto,
  BulkAssignLeadsResultDto,
  AppConfigDto,
  AddLeadMemberBodyDto,
  LeadTeamCandidateDto,
  LeadTeamPart,
  LeadWorkKind,
  AssignLeadBodyDto,
  CallDto,
  ChangeLeadStatusBodyDto,
  CompleteLeadDesignBodyDto,
  LeadStatus,
  CreateLeadBodyDto,
  ImportLeadsBodyDto,
  ImportResultDto,
  LeadActivityDto,
  LeadDesignDto,
  LeadDto,
  PaginatedDto,
  RecordVisitBodyDto,
  UpdateLeadBodyDto,
  UploadTicketDto,
  VisitDto,
} from '@vastu/contracts';
import type { LeadFilters } from '@/lib/leads';
import { addToBoard, movedLead, removeFromBoard, type BoardData } from '@/lib/board';
import { api } from './client';

export const PAGE_SIZE = 20;

export const useLeads = (f: LeadFilters, enabled = true) =>
  useQuery({
    queryKey: ['leads', 'list', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<LeadDto>>('/leads', {
        query: {
          page: f.page,
          pageSize: PAGE_SIZE,
          search: f.search,
          status: f.status.join(',') || undefined,
          source: f.source.join(',') || undefined,
          product: f.product.join(',') || undefined,
          priority: f.priority.join(',') || undefined,
          assignedTo: f.assignedTo,
          stuck: f.stuck ? 'true' : undefined,
          followUp: f.followUp ?? undefined,
          excludeLost: f.status.length === 0 && !f.showLost ? 'true' : undefined,
        },
        signal,
      }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useLead = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['leads', 'detail', id],
    queryFn: ({ signal }) => api<LeadDto>(`/leads/${id}`, { signal }),
    enabled,
  });

export const useLeadTimeline = (id: string) =>
  useQuery({
    queryKey: ['leads', 'timeline', id],
    queryFn: ({ signal }) => api<LeadActivityDto[]>(`/leads/${id}/timeline`, { signal }),
  });

/** Who a lead can be handed to, and whether this person deals with unassigned leads (the setting). */
export const useAssignOptions = (enabled = true) =>
  useQuery({
    queryKey: ['leads', 'assign-options'],
    queryFn: ({ signal }) => api<AssignOptionsDto>('/leads/assign-options', { signal }),
    enabled,
    staleTime: 60_000,
  });
export const useSalespeople = (enabled = true) => {
  const q = useAssignOptions(enabled);
  return { ...q, data: q.data?.salespeople };
};

/** How many leads nobody owns yet: the red dot on the Unassigned filter. */
export const useUnassignedCount = (enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'unassigned-count'],
    queryFn: ({ signal }) =>
      api<PaginatedDto<LeadDto>>('/leads', { query: { assignedTo: 'unassigned', pageSize: 1, excludeLost: 'true' }, signal }).then((r) => r.total),
    enabled,
    refetchInterval: 60_000,
  });

export function useBulkAssignLeads() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkAssignLeadsBodyDto) =>
      api<BulkAssignLeadsResultDto>('/leads/bulk-assign', { method: 'POST', body }),
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: ['leads'] }), qc.invalidateQueries({ queryKey: ['dashboard'] })]),
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['leads'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

export function useCreateLead() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: CreateLeadBodyDto) => api<LeadDto>('/leads', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useUpdateCoordinates(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: import('@vastu/contracts').LeadCoordinates) =>
      api(`/leads/${id}/coordinates`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useUpdateLead(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: UpdateLeadBodyDto) =>
      api<LeadDto>(`/leads/${id}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useChangeLeadStatus() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: ChangeLeadStatusBodyDto & { id: string }) =>
      api<LeadDto>(`/leads/${id}/status`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useAssignLead() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: AssignLeadBodyDto & { id: string }) =>
      api<LeadDto>(`/leads/${id}/assign`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export const useEstimatorCandidates = (enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'estimator-candidates'],
    queryFn: ({ signal }) =>
      api<Array<{ id: string; name: string }>>('/leads/estimator-candidates', { signal }),
    enabled,
    staleTime: 60_000,
  });

export function useSetEstimators() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; userIds: string[]; leadId: string | null }) =>
      api<LeadDto>(`/leads/${id}/estimators`, { method: 'PUT', body }),
    onSuccess: invalidate,
  });
}

export const useLeadCalls = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'calls', id],
    queryFn: ({ signal }) => api<CallDto[]>(`/leads/${id}/calls`, { signal }),
    enabled,
  });

export const useLeadVisits = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'visits', id],
    queryFn: ({ signal }) => api<VisitDto[]>(`/leads/${id}/visits`, { signal }),
    enabled,
  });

export const signVisitMediaUpload = (leadId: string) =>
  api<UploadTicketDto>(`/leads/${leadId}/visits/media-upload/sign`, { method: 'POST' });

export function useRecordVisit(leadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RecordVisitBodyDto) =>
      api<VisitDto>(`/leads/${leadId}/visits`, { method: 'POST', body }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['leads', 'visits', leadId] }),
        qc.invalidateQueries({ queryKey: ['leads', 'timeline', leadId] }),
        qc.invalidateQueries({ queryKey: ['leads', 'detail', leadId] }),
      ]),
  });
}

/** Measurement, design or estimate entries, newest first. */
export const useLeadDesigns = (id: string, enabled: boolean, kind: LeadWorkKind = 'DESIGN', deleted = false) =>
  useQuery({
    queryKey: ['leads', 'work', kind, id, deleted],
    queryFn: ({ signal }) => api<LeadDesignDto[]>(`/leads/${id}/work/${kind}`, {
      signal, query: { deleted: deleted ? 'true' : undefined },
    }),
    enabled,
  });

export function useMeasurementDeletion(leadId: string, kind: LeadWorkKind = 'MEASUREMENT') {
  const qc = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: (body: { id: string; deleted: boolean }) =>
      api(`/leads/${leadId}/work/${kind}/deletion`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', 'work', kind, leadId] }),
  });
}

export const signLeadDesignUpload = (leadId: string, kind: LeadWorkKind = 'DESIGN') =>
  api<UploadTicketDto>(`/leads/${leadId}/work/${kind}/media-upload/sign`, { method: 'POST' });

export function useCompleteLeadDesign(leadId: string, kind: LeadWorkKind = 'DESIGN') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CompleteLeadDesignBodyDto) =>
      api<LeadDesignDto>(`/leads/${leadId}/work/${kind}`, { method: 'POST', body }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['leads', 'work', kind, leadId] }),
        qc.invalidateQueries({ queryKey: ['leads', 'timeline', leadId] }),
        qc.invalidateQueries({ queryKey: ['leads', 'detail', leadId] }),
        qc.invalidateQueries({ queryKey: ['leads', 'list'] }),
        qc.invalidateQueries({ queryKey: ['leads', 'board'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
      ]),
  });
}

/** Active people who can do a part on a lead (OTHER: anyone on staff). */
export const useLeadTeamCandidates = (leadId: string, part: LeadTeamPart, enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'team-candidates', leadId, part],
    queryFn: ({ signal }) =>
      api<LeadTeamCandidateDto[]>(`/leads/${leadId}/team/candidates`, { query: { part }, signal }),
    enabled,
    staleTime: 60_000,
  });

export function useAddLeadMember(leadId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: AddLeadMemberBodyDto) =>
      api<LeadDto>(`/leads/${leadId}/team`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useRemoveLeadMember(leadId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (userId: string) =>
      api<LeadDto>(`/leads/${leadId}/team/${userId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export const BOARD_PAGE_SIZE = 50;

/** One board column: its own paged query, so "load more" and the count are per column. */
export const useBoardColumn = (status: LeadStatus, f: LeadFilters) =>
  useInfiniteQuery({
    queryKey: ['leads', 'board', status, f.search, f.source.join(','), f.product.join(','), f.priority.join(','), f.assignedTo, f.stuck, f.followUp],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api<PaginatedDto<LeadDto>>('/leads', {
        query: {
          page: pageParam,
          pageSize: BOARD_PAGE_SIZE,
          status,
          search: f.search,
          source: f.source.join(',') || undefined,
          product: f.product.join(',') || undefined,
          priority: f.priority.join(',') || undefined,
          assignedTo: f.assignedTo,
          stuck: f.stuck ? 'true' : undefined,
          followUp: f.followUp ?? undefined,
        },
        signal,
      }),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });

/** A drag that needs no extra input: moves the card at once, rolls back (and says so) if the API refuses. */
export function useMoveLead() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ lead, to }: { lead: LeadDto; to: LeadStatus }) =>
      api<LeadDto>(`/leads/${lead.id}/status`, { method: 'POST', body: { status: to } }),
    onMutate: async ({ lead, to }) => {
      await qc.cancelQueries({ queryKey: ['leads', 'board'] });
      const snapshot = qc.getQueriesData<BoardData>({ queryKey: ['leads', 'board'] });
      const moved = movedLead(lead, to);
      for (const [key, data] of snapshot) {
        if (!data) continue;
        const column = key[2];
        if (column === lead.status) qc.setQueryData<BoardData>(key, removeFromBoard(data, lead.id));
        else if (column === to) qc.setQueryData<BoardData>(key, addToBoard(data, moved));
      }
      return { snapshot };
    },
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) qc.setQueryData(key, data);
    },
    onSettled: invalidate,
  });
}

export const IMPORT_BATCH = 500;

/** One batch of at most 500 rows. The dialog sends bigger files as several batches, in order. */
export function useImportBatch() {
  return useMutation({
    mutationFn: (body: ImportLeadsBodyDto) =>
      api<ImportResultDto>('/leads/import', { method: 'POST', body }),
  });
}

/** Call once after the last batch so lists and the dashboard pick up the new leads. */
export function useRefreshLeads() {
  return useInvalidate();
}

/**
 * Features that are not ready everywhere yet (`coming_soon` = show it greyed). Read from the same
 * public config the phone app uses.
 */
export const useFeature = (name: 'callLogging') => {
  const q = useQuery({
    queryKey: ['app', 'features'],
    queryFn: ({ signal }) =>
      api<AppConfigDto>('/app/config', { query: { platform: 'android' }, signal }),
    staleTime: 5 * 60_000,
  });
  return q.data?.features[name] ?? 'coming_soon';
};

/**
 * Is the person on at least one lead? Asked only of teams that merely view leads, to decide
 * whether their "My leads" menu item shows.
 */
export const useOnALead = (enabled: boolean) =>
  useQuery({
    queryKey: ['leads', 'on-one'],
    queryFn: ({ signal }) =>
      api<PaginatedDto<LeadDto>>('/leads', { query: { page: 1, pageSize: 1 }, signal }),
    select: (page) => page.total > 0,
    enabled,
    staleTime: 60_000,
  });
