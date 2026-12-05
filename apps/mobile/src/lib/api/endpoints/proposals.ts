import type {
  AddProposalFileBodyDto,
  CatalogItemDto,
  CreateProposalBodyDto,
  UpdateProposalBodyDto,
  PaginatedDto,
  ProposalDto,
  ProposalKind,
  ProposalStatus,
  ProposalTemplate,
  ProposalTemplateSummaryDto,
  SendProposalResponseDto,
  SendProposalWhatsappBodyDto,
  SendProposalWhatsappResponseDto,
  UploadTicketDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

export const PROPOSALS_PAGE_SIZE = 20;

export type ProposalsQuery = {
  page: number;
  status?: ProposalStatus;
  leadId?: string;
  kind?: ProposalKind;
};

function qs(params: Record<string, string | number | undefined>) {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export const listProposals = (q: ProposalsQuery, signal?: AbortSignal) =>
  request<PaginatedDto<ProposalDto>>(
    'GET',
    `/proposals${qs({
      page: q.page,
      pageSize: PROPOSALS_PAGE_SIZE,
      status: q.status,
      leadId: q.leadId,
      kind: q.kind,
    })}`,
    undefined,
    { signal },
  );

export const getProposal = (id: string, signal?: AbortSignal) =>
  request<ProposalDto>('GET', `/proposals/${encodeURIComponent(id)}`, undefined, { signal });

export const sendProposal = (id: string) =>
  request<SendProposalResponseDto>('POST', `/proposals/${encodeURIComponent(id)}/send`, {});

export const sendProposalWhatsapp = (id: string, body: SendProposalWhatsappBodyDto = {}) =>
  request<SendProposalWhatsappResponseDto>(
    'POST',
    `/proposals/${encodeURIComponent(id)}/send-whatsapp`,
    body,
  );

/** Copies a (possibly frozen) proposal into a new DRAFT with its own number and link. */
export const duplicateProposal = (id: string) =>
  request<ProposalDto>('POST', `/proposals/${encodeURIComponent(id)}/duplicate`, {});

export const createProposal = (body: CreateProposalBodyDto) =>
  request<ProposalDto>('POST', '/proposals', body);

/** Drafts only. */
export const updateProposal = (id: string, body: UpdateProposalBodyDto) =>
  request<ProposalDto>('PATCH', `/proposals/${encodeURIComponent(id)}`, body);

export const deleteProposal = (id: string) =>
  request<unknown>('DELETE', `/proposals/${encodeURIComponent(id)}`);

export const signProposalFileUpload = (id: string) =>
  request<UploadTicketDto>('POST', `/proposals/${encodeURIComponent(id)}/files/upload/sign`, {});

export const addProposalFile = (id: string, body: AddProposalFileBodyDto) =>
  request<ProposalDto>('POST', `/proposals/${encodeURIComponent(id)}/files`, body);

export const removeProposalFile = (id: string, fileId: string) =>
  request<ProposalDto>(
    'DELETE',
    `/proposals/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`,
  );

export const listProposalTemplates = (signal?: AbortSignal) =>
  request<{ items: ProposalTemplateSummaryDto[] }>('GET', '/proposal-templates', undefined, {
    signal,
  });

export const duplicateProposalTemplate = (key: string, name?: string) =>
  request<ProposalTemplate>(
    'POST',
    `/proposal-templates/${encodeURIComponent(key)}/duplicate`,
    name ? { name } : {},
  );

export const deleteProposalTemplate = (key: string) =>
  request<unknown>('DELETE', `/proposal-templates/${encodeURIComponent(key)}`);

/** Products for the quotation builder: stock items with their optional rate. */
export const listCatalog = (search: string, signal?: AbortSignal) =>
  request<{ items: CatalogItemDto[] }>(
    'GET',
    `/proposals/catalog${qs({ search: search || undefined })}`,
    undefined,
    { signal },
  ).then((r) => r.items);

export const renameProposalFile = (id: string, fileId: string, name: string) =>
  request<ProposalDto>(
    'PATCH',
    `/proposals/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`,
    { name },
  );
