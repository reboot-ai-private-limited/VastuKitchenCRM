import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AddProposalFileBodyDto,
  CreateProposalBodyDto,
  ProposalDto,
  ProposalKind,
  ProposalStatus,
  UpdateProposalBodyDto,
  SendProposalWhatsappBodyDto,
  WhatsappTemplateDto,
} from '@vastu/contracts';
import {
  addProposalFile,
  createProposal,
  deleteProposal,
  deleteProposalTemplate,
  duplicateProposal,
  duplicateProposalTemplate,
  getProposal,
  listCatalog,
  listProposals,
  listProposalTemplates,
  removeProposalFile,
  sendProposal,
  sendProposalWhatsapp,
  updateProposal,
} from '@/lib/api/endpoints/proposals';
import { getTemplateHeaderImageSource, listWhatsappTemplates } from '@/lib/api/endpoints/whatsapp';

export const useProposalsList = (status?: ProposalStatus, leadId?: string, kind?: ProposalKind) =>
  useInfiniteQuery({
    queryKey: ['proposals', 'list', { status, leadId, kind }],
    queryFn: ({ pageParam, signal }) =>
      listProposals({ page: pageParam, status, leadId, kind }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (d) => {
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((p) => !seen.has(p.id) && seen.add(p.id));
    },
  });

export const useProposalDetail = (id: string) =>
  useQuery({
    queryKey: ['proposals', 'detail', id],
    queryFn: ({ signal }) => getProposal(id, signal),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === 'SENT' ? 30_000 : false),
  });

function useAfterSend(id: string) {
  const qc = useQueryClient();
  return (proposal: ProposalDto) => {
    qc.setQueryData(['proposals', 'detail', id], proposal);
    void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

/** Marks a draft as sent (freezing it) and returns the share link. */
export function useSendProposal(id: string) {
  const after = useAfterSend(id);
  return useMutation({
    mutationFn: () => sendProposal(id),
    onSuccess: (res) => after(res.proposal),
  });
}

export function useSendProposalWhatsapp(id: string) {
  const after = useAfterSend(id);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SendProposalWhatsappBodyDto) => sendProposalWhatsapp(id, body),
    onSuccess: (res) => after(res.proposal),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['proposals', 'detail', id] });
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export function useDeleteProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteProposal(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['proposals'] });
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export const useProposalTemplates = () =>
  useQuery({
    queryKey: ['proposal-templates', 'list'],
    queryFn: ({ signal }) => listProposalTemplates(signal),
    staleTime: 60_000,
  });

export function useDuplicateProposalTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; name?: string }) => duplicateProposalTemplate(v.key, v.name),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['proposal-templates'] }),
  });
}

export function useDeleteProposalTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => deleteProposalTemplate(key),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['proposal-templates'] }),
  });
}

export function useDuplicateProposal(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => duplicateProposal(id),
    onSuccess: (copy) => {
      qc.setQueryData(['proposals', 'detail', copy.id], copy);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export function useCreateProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProposalBodyDto) => createProposal(body),
    onSuccess: (p) => {
      qc.setQueryData(['proposals', 'detail', p.id], p);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export function useUpdateProposal(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProposalBodyDto) => updateProposal(id, body),
    onSuccess: (p) => {
      qc.setQueryData(['proposals', 'detail', id], p);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export function useAddProposalFile(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AddProposalFileBodyDto) => addProposalFile(id, body),
    onSuccess: (p) => {
      qc.setQueryData(['proposals', 'detail', id], p);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

export function useRemoveProposalFile(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileId: string) => removeProposalFile(id, fileId),
    onSuccess: (p) => {
      qc.setQueryData(['proposals', 'detail', id], p);
      void qc.invalidateQueries({ queryKey: ['proposals', 'list'] });
    },
  });
}

/**
 * Approved WhatsApp templates for the send sheet. Staff without the WhatsApp section get a 403 here:
 * the sheet then simply offers the default message, so this never retries.
 */
export const useWhatsappTemplates = (enabled: boolean) =>
  useQuery({
    queryKey: ['whatsapp', 'templates'],
    queryFn: ({ signal }) => listWhatsappTemplates(signal),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

/**
 * The stored header picture of a template, for the live preview. Uses an authenticated source
 * against `GET /whatsapp/templates/:id/header`; falls back to `sampleUrl` when unavailable.
 */
export const useTemplateHeaderImage = (template: WhatsappTemplateDto | null) =>
  useQuery({
    queryKey: ['whatsapp', 'template-header', template?.id ?? ''],
    enabled: template?.headerMedia?.format === 'IMAGE' && template.headerMedia.hasPreview,
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    retry: false,
    queryFn: () => getTemplateHeaderImageSource(template!.id),
  });

/** Product search for the quotation builder. Empty search lists the first products. */
export const useCatalog = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: ['proposals', 'catalog', search],
    queryFn: ({ signal }) => listCatalog(search, signal),
    enabled,
    staleTime: 30_000,
  });
