import { describe, expect, it } from 'vitest';
import type { Proposal } from '../domain/proposal.entity.js';
import { inr, ReactPdfQuotation } from './reactPdfQuotation.adapter.js';

describe('ReactPdfQuotation', () => {
  it('renders a PDF for a built quotation', async () => {
    const proposal = {
      number: 'VK-2026-0018',
      title: 'Modular Kitchen',
      customer: { name: 'Mr. Sarkar', phone: '9000000302', city: 'Siliguri', siteAddress: null },
      items: [
        {
          title: 'Base cabinets',
          description: null,
          quantity: 60,
          unit: 'sq.ft',
          unitPrice: 2500,
          lineTotal: 150000,
        },
      ],
      subtotal: 150000,
      discount: 10000,
      gstPercent: 18,
      taxAmount: 25200,
      total: 165200,
      terms: 'Payment as per milestones.',
      notes: null,
      validUntil: new Date('2027-01-03'),
    } as unknown as Proposal;
    const pdf = await new ReactPdfQuotation().render({
      proposal,
      company: {
        name: 'Vastu Kitchen',
        tagline: 'Modular Kitchen',
        address: 'Siliguri',
        phone: '90000 00000',
      },
      issuedAt: new Date('2026-12-04'),
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(inr(165200)).toBe('Rs. 1,65,200');
  });
});
