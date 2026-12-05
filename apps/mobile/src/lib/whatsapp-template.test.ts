import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WhatsappTemplateDto } from '@vastu/contracts';
import {
  brochureTitle,
  isBrochureTemplate,
  isQuotationTemplate,
  previewParts,
  slotLabel,
  templateFormState,
  templatePayload,
} from './whatsapp-template';

const tpl = (over: Partial<WhatsappTemplateDto> = {}): WhatsappTemplateDto => ({
  id: 't1',
  name: 'brochure_kitchen',
  language: 'en',
  category: 'MARKETING',
  status: 'APPROVED',
  bodyText: 'Hi {{1}}',
  headerText: null,
  footerText: null,
  variables: [
    { id: 'body.1', component: 'body', token: '1' },
    { id: 'button.0.1', component: 'button', token: '1' },
  ],
  buttons: [],
  headerMedia: null,
  ...over,
});

const media = (format: 'IMAGE' | 'DOCUMENT' | 'VIDEO', hasStoredFile = true) => ({
  format,
  hasStoredFile,
  hasPreview: false,
  sampleUrl: null,
});

test('template kinds are told apart by name and header', () => {
  assert.equal(isBrochureTemplate(tpl()), true);
  assert.equal(isBrochureTemplate(tpl({ name: 'brochure_wardrobe', headerMedia: media('IMAGE') })), true);
  assert.equal(isBrochureTemplate(tpl({ name: 'proposal_pdf' })), false);
  assert.equal(isQuotationTemplate(tpl({ name: 'proposal_pdf', headerMedia: media('DOCUMENT', false) })), true);
  assert.equal(isQuotationTemplate(tpl({ name: 'brochure_x', headerMedia: media('DOCUMENT', false) })), false);
});

test('brochureTitle strips prefix and underscores', () => {
  assert.equal(brochureTitle({ name: 'brochure_modular_kitchen' }), 'modular kitchen');
  assert.equal(brochureTitle({ name: 'brochure-wardrobe' }), 'wardrobe');
  assert.equal(brochureTitle({ name: 'brochure_' }), 'brochure_');
});

test('previewParts highlights unfilled placeholders and fills known values', () => {
  assert.deepEqual(previewParts('Hi {{1}}, order {{2}} ready', { 'body.1': ' Anita ' }), [
    { text: 'Hi ', filled: true },
    { text: 'Anita', filled: true },
    { text: ', order ', filled: true },
    { text: '{{2}}', filled: false },
    { text: ' ready', filled: true },
  ]);
  assert.deepEqual(previewParts('{{first_name}}!', { 'header.first_name': 'Ravi' }, 'header'), [
    { text: 'Ravi', filled: true },
    { text: '!', filled: true },
  ]);
  assert.deepEqual(previewParts('no slots', {}), [{ text: 'no slots', filled: true }]);
});

test('slotLabel handles known templates and generic slot ids', () => {
  assert.equal(slotLabel('body.1', 'proposal_share'), 'Customer first name');
  assert.equal(slotLabel('body.2'), 'Value for {{2}}');
  assert.equal(slotLabel('button.0.1'), 'Button 1 link value');
  assert.equal(slotLabel('header.location'), 'Header location (JSON)');
});

test('payload defaults body.1 to the first name and blanks button slots', () => {
  const p = templatePayload(tpl(), {}, 'Asha', ' https://x.test/c.jpg ');
  assert.deepEqual(p.variables, { 'body.1': 'Asha', 'button.0.1': '' });
  assert.equal(p.headerMediaLink, 'https://x.test/c.jpg');
});

test('an image header without a stored file needs an https link', () => {
  const t = tpl({ headerMedia: media('IMAGE', false) });
  assert.equal(templateFormState(t, { 'body.1': 'A' }, '').canSubmit, false);
  assert.equal(templateFormState(t, { 'body.1': 'A' }, 'http://x').canSubmit, false);
  assert.equal(templateFormState(t, { 'body.1': 'A' }, 'https://x.test/a.jpg').canSubmit, true);
});
