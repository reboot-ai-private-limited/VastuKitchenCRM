import type { Proposal } from './proposal.entity.js';
import type { CompanyProfile } from './settings.port.js';

/** Renders a built quotation (a proposal with line items) as a branded A4 PDF. */
export interface QuotationPdfPort {
  render(input: { proposal: Proposal; company: CompanyProfile; issuedAt: Date }): Promise<Buffer>;
}
