'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { leadProposalPages } from '@vastu/contracts';
import type {
  BrochureLibraryView,
  CatalogItemDto,
  CreateProposalBodyDto,
  PaginatedDto,
  ProposalDto,
  ProposalWhatsappTemplatesDto,
  AddProposalFileBodyDto,
  UploadTicketDto,
  ProposalKind,
  ProposalStatus,
  SendProposalResponseDto,
  SendProposalWhatsappBodyDto,
  SendProposalWhatsappResponseDto,
  UpdateProposalBodyDto,
} from '@vastu/contracts';
import { api } from './client';

export function useBrochureLibrary(enabled = true) {
  return useQuery({
    queryKey: ['brochure-master'],
    // The catalogue ships with this web build. Avoid signed storage and API host aliases.
    select: (library: BrochureLibraryView) => {
      const urls = { ...library.urls };
      for (const entry of library.entries) {
        for (const file of entry.files) {
          const photo = /\/brochure-master\/catalog-([a-z0-9-]+\.webp)$/.exec(file.publicId);
          if (photo && file.kind === 'IMAGE') urls[file.publicId] = '/images/modular-kitchen/' + photo[1];
        }
      }
      return { ...library, urls };
    },
    queryFn: ({ signal }) => api<BrochureLibraryView>('/proposals/brochure-master', { signal }),
    enabled,
  });
}

export const PROPOSAL_PAGE_SIZE = 20;

export const useLeadBrochures = (leadId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['proposals', 'list', 'lead-brochures', leadId],
    enabled,
    queryFn: ({ signal }) =>
      leadProposalPages((page) =>
        api<PaginatedDto<ProposalDto>>('/proposals', {
          query: { page, pageSize: 100, leadId, kind: 'BROCHURE' },
          signal,
        }),
      ),
  });

export const useProposals = (f: {
  page: number;
  status: ProposalStatus | null;
  leadId?: string | null;
  kind?: ProposalKind;
  search?: string;
  won?: boolean;
  type?: string | null;
  from?: string | null;
  to?: string | null;
}) =>
  useQuery({
    queryKey: ['proposals', 'list', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<ProposalDto>>('/proposals', {
        query: {
          page: f.page,
          pageSize: PROPOSAL_PAGE_SIZE,
          status: f.status,
          leadId: f.leadId,
          kind: f.kind,
          search: f.search || undefined,
          won: f.won ? 'true' : undefined,
          type: f.type,
          from: f.from,
          to: f.to,
        },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useProposal = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['proposals', 'detail', id],
    queryFn: ({ signal }) => api<ProposalDto>(`/proposals/${id}`, { signal }),
    enabled,
    // A sent proposal's "seen" panel should notice a customer opening it while this page is open.
    refetchInterval: (q) => (q.state.data?.status === 'SENT' ? 30_000 : false),
  });

function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['proposals'] }),
      qc.invalidateQueries({ queryKey: ['leads'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
}

export function useCreateProposal() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: CreateProposalBodyDto) =>
      api<ProposalDto>('/proposals', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useUpdateProposal(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: UpdateProposalBodyDto) =>
      api<ProposalDto>(`/proposals/${id}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useSetProposalTypes(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (productTypes: string[]) =>
      api<ProposalDto>(`/proposals/${id}/types`, { method: 'PUT', body: { productTypes } }),
    onSuccess: invalidate,
  });
}

export function useSendProposal(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => api<SendProposalResponseDto>(`/proposals/${id}/send`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

/**
 * Sends the template message (and freezes a draft). Invalidates on failure too: the server freezes the
 * draft before it tries WhatsApp, so a failed send still changed the proposal.
 */
export function useSendProposalWhatsapp(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: SendProposalWhatsappBodyDto) =>
      api<SendProposalWhatsappResponseDto>(`/proposals/${id}/send-whatsapp`, {
        method: 'POST',
        body,
      }),
    onSettled: invalidate,
  });
}

export function useDuplicateProposal() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<ProposalDto>(`/proposals/${id}/duplicate`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useDeleteProposal() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api(`/proposals/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

/* ── a proposal's files (kind FILES) ─────────────────────────────────────── */

export const signProposalFileUpload = (id: string) =>
  api<UploadTicketDto>(`/proposals/${id}/files/upload/sign`, { method: 'POST' });

function useFileMutation<V>(id: string, call: (v: V) => Promise<ProposalDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (p) => {
      qc.setQueryData(['proposals', 'detail', id], p);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export const useAddProposalFile = (id: string) =>
  useFileMutation(id, (body: AddProposalFileBodyDto) =>
    api<ProposalDto>(`/proposals/${id}/files`, { method: 'POST', body }),
  );

export const useRenameProposalFile = (id: string) =>
  useFileMutation(id, (v: { fileId: string; name: string }) =>
    api<ProposalDto>(`/proposals/${id}/files/${v.fileId}`, {
      method: 'PATCH',
      body: { name: v.name },
    }),
  );

export const useRemoveProposalFile = (id: string) =>
  useFileMutation(id, (fileId: string) =>
    api<ProposalDto>(`/proposals/${id}/files/${fileId}`, { method: 'DELETE' }),
  );

/** Products for the quotation builder: stock items with their optional rate. */
export const useCatalog = (search: string, enabled = true) =>
  useQuery<CatalogItemDto[]>({
    queryKey: ['proposals', 'catalog', search],
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api<{ items: CatalogItemDto[] }>('/proposals/catalog', {
        query: { search: search || undefined },
        signal,
      }).then((r) => r.items),
  });

/** The WhatsApp templates proposals are sent with (set on the server), with wording and picture. */
export const useProposalWhatsappTemplates = (enabled: boolean) =>
  useQuery({
    queryKey: ['proposals', 'whatsapp-templates'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) =>
      api<ProposalWhatsappTemplatesDto>('/proposals/whatsapp-templates', { signal }),
  });
