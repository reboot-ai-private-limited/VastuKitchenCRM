import { AppError } from '@/shared/errors/AppError.js';
import type { Proposal } from '../../domain/proposal.entity.js';
import type { ActorRef } from '../../domain/leadsGateway.port.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type { QuotationPdfPort } from '../../domain/quotationPdf.port.js';
import type { ProposalSettingsPort } from '../../domain/settings.port.js';
import type { ProposalAccess } from '../services/proposalSupport.js';

export interface PdfResult {
  buffer: Buffer;
  filename: string;
}

/** The branded quotation PDF of a proposal built from line items. Same bytes for the customer's link and for staff. */
export class QuotationPdfUseCases {
  constructor(
    private readonly proposals: ProposalRepositoryPort,
    private readonly access: ProposalAccess,
    private readonly pdf: QuotationPdfPort,
    private readonly settings: ProposalSettingsPort,
  ) {}

  private async render(p: Proposal): Promise<PdfResult> {
    if (p.items.length === 0) throw AppError.notFound('This proposal has no quotation.');
    const buffer = await this.pdf.render({
      proposal: p,
      company: await this.settings.company(),
      issuedAt: p.sentAt ?? p.createdAt,
    });
    return { buffer, filename: `Quotation-${p.number}.pdf` };
  }

  /** Customer link: sent proposals only; a draft is private. */
  async forToken(token: string): Promise<PdfResult> {
    const p = await this.proposals.findByToken(token);
    if (!p || p.status !== 'SENT') throw AppError.notFound('Proposal not found.');
    return this.render(p);
  }

  /** Staff: a draft too (to check it before sending). */
  async forStaff(actor: ActorRef, id: string): Promise<PdfResult> {
    return this.render(await this.access.load(id, actor));
  }
}
