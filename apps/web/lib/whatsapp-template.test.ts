import { describe, expect, it } from 'vitest';
import { isBrochureTemplate, isQuotationTemplate } from './whatsapp-template';

const t = (name: string, format: 'IMAGE' | 'DOCUMENT' | 'VIDEO' | null) => ({
  name,
  headerMedia: format ? { format, hasStoredFile: true } : null,
});

describe('template kinds', () => {
  it('brochures are brochure_* templates, with or without an image header', () => {
    expect(isBrochureTemplate(t('brochure_wardrobe', 'IMAGE'))).toBe(true);
    expect(isBrochureTemplate(t('brochure_wardrobe', null))).toBe(true);
    expect(isBrochureTemplate(t('order_shipped', 'IMAGE'))).toBe(false);
    expect(isBrochureTemplate(t('verification_code', null))).toBe(false);
  });
  it('quotation templates are proposal_* with a document header', () => {
    expect(isQuotationTemplate(t('proposal_quotation', 'DOCUMENT'))).toBe(true);
    expect(isQuotationTemplate(t('proposal_share', null))).toBe(false);
    expect(isQuotationTemplate(t('invoice', 'DOCUMENT'))).toBe(false);
  });
});
