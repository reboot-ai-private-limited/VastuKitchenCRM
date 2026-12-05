import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WhatsappTemplateDto } from '@vastu/contracts';
import {
  isBrochureTemplate,
  isQuotationTemplate,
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
  variables: [
    { id: 'body.1', component: 'body', token: '1' },
    { id: 'button.0.1', component: 'button', token: '1' },
  ],
  headerMedia: null,
  ...over,
});

test('template kinds are told apart by name and header', () => {
  assert.equal(isBrochureTemplate(tpl()), true);
  assert.equal(isBrochureTemplate(tpl({ name: 'proposal_pdf' })), false);
  const doc = { format: 'DOCUMENT' as const, hasStoredFile: false };
  assert.equal(isQuotationTemplate(tpl({ name: 'proposal_pdf', headerMedia: doc })), true);
  assert.equal(isQuotationTemplate(tpl({ name: 'brochure_x', headerMedia: doc })), false);
});

test('payload defaults body.1 to the first name and blanks button slots', () => {
  const p = templatePayload(tpl(), {}, 'Asha', ' https://x.test/c.jpg ');
  assert.deepEqual(p.variables, { 'body.1': 'Asha', 'button.0.1': '' });
  assert.equal(p.headerMediaLink, 'https://x.test/c.jpg');
});

test('an image header without a stored file needs an https link', () => {
  const t = tpl({ headerMedia: { format: 'IMAGE', hasStoredFile: false } });
  assert.equal(templateFormState(t, { 'body.1': 'A' }, '').canSubmit, false);
  assert.equal(templateFormState(t, { 'body.1': 'A' }, 'http://x').canSubmit, false);
  assert.equal(templateFormState(t, { 'body.1': 'A' }, 'https://x.test/a.jpg').canSubmit, true);
});
