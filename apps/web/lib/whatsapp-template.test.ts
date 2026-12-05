import { describe, expect, it } from 'vitest';
import {
  isBrochureTemplate,
  previewParts,
} from './whatsapp-template';

const t = (name: string, format: 'IMAGE' | 'DOCUMENT' | 'VIDEO' | null) => ({
  name,
  headerMedia: format ? { format, hasStoredFile: true, hasPreview: false, sampleUrl: null } : null,
});

describe('template kinds', () => {
  it('brochures are brochure_* templates, with or without an image header', () => {
    expect(isBrochureTemplate(t('brochure_wardrobe', 'IMAGE'))).toBe(true);
    expect(isBrochureTemplate(t('brochure_wardrobe', null))).toBe(true);
    expect(isBrochureTemplate(t('order_shipped', 'IMAGE'))).toBe(false);
    expect(isBrochureTemplate(t('verification_code', null))).toBe(false);
  });
});

describe('previewParts', () => {
  it('fills known slots and leaves unfilled ones as highlighted placeholders', () => {
    expect(previewParts('Hi {{1}}, order {{2}} ready', { 'body.1': ' Anita ' })).toEqual([
      { text: 'Hi ', filled: true },
      { text: 'Anita', filled: true },
      { text: ', order ', filled: true },
      { text: '{{2}}', filled: false },
      { text: ' ready', filled: true },
    ]);
  });

  it('handles named slots and header text', () => {
    expect(previewParts('{{first_name}}!', { 'header.first_name': 'Ravi' }, 'header')).toEqual([
      { text: 'Ravi', filled: true },
      { text: '!', filled: true },
    ]);
    expect(previewParts('no slots', {})).toEqual([{ text: 'no slots', filled: true }]);
  });
});
