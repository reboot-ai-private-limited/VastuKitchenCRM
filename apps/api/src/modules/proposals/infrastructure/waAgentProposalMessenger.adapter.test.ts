import { describe, expect, it, vi } from 'vitest';
import type { WaAgentClient, WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';
import { WaAgentProposalMessenger, brochureVariables } from './waAgentProposalMessenger.adapter.js';

describe('brochureVariables', () => {
  it('defaults body.1 to the first name and sets button slots to the encoded link code', () => {
    expect(brochureVariables({ 'body.2': 'Kitchens', 'button.0.1': '' }, 'Anita', 'a b/c')).toEqual(
      {
        'body.1': 'Anita',
        'body.2': 'Kitchens',
        'button.0.1': 'a%20b%2Fc',
      },
    );
    expect(brochureVariables({ 'body.1': 'Mr Sen' }, 'Anita', 'tok')).toEqual({
      'body.1': 'Mr Sen',
    });
  });
});

const tpl = (id: string, status = 'APPROVED'): WaAgentTemplate => ({
  id,
  name: id,
  language: 'en',
  category: 'UTILITY',
  status,
  bodyText: 'Hi {{1}}',
  headerText: null,
  footerText: null,
  variables: [],
  buttons: [],
  headerMedia: null,
});

describe('WaAgentProposalMessenger', () => {
  it('describes the env-configured templates, approved only, and caches the list', async () => {
    const listTemplates = vi.fn(async () => [tpl('link1'), tpl('pdf1'), tpl('other')]);
    const client = { listTemplates } as unknown as WaAgentClient;
    let now = 0;
    const m = new WaAgentProposalMessenger(client, { id: 'link1' }, 'pdf1', () => now);
    expect(m.pdfConfigured).toBe(true);
    expect((await m.describeTemplates()).link?.id).toBe('link1');
    expect((await m.describeTemplates()).pdf?.id).toBe('pdf1');
    expect(listTemplates).toHaveBeenCalledTimes(1);
    now = 6 * 60_000;
    await m.describeTemplates();
    expect(listTemplates).toHaveBeenCalledTimes(2);
  });

  it('hides a template that is not approved, and survives WA AGENT being down', async () => {
    const listTemplates = vi.fn().mockResolvedValueOnce([tpl('link1', 'PENDING')]);
    const m = new WaAgentProposalMessenger({ listTemplates } as unknown as WaAgentClient, { id: 'link1' });
    expect(m.pdfConfigured).toBe(false);
    expect(await m.describeTemplates()).toEqual({ link: null, pdf: null });
    const down = new WaAgentProposalMessenger(
      { listTemplates: vi.fn().mockRejectedValue(new Error('down')) } as unknown as WaAgentClient,
      { id: 'link1' },
    );
    expect(await down.describeTemplates()).toEqual({ link: null, pdf: null });
  });

  it('sends the PDF template with the quotation link as the document header', async () => {
    const sendTemplate = vi.fn(async () => ({ wamid: 'w1', messageId: 'm1', deduplicated: false }));
    const listTemplates = vi.fn(async () => [{ ...tpl('pdf1'), variables: [] }]);
    const m = new WaAgentProposalMessenger(
      { sendTemplate, listTemplates } as unknown as WaAgentClient,
      { id: 'link1' },
      'pdf1',
    );
    const res = await m.sendLink({
      to: '9000000000',
      firstName: 'Anita',
      number: 'P-1',
      companyName: 'Vastu',
      token: 't',
      idempotencyKey: 'k',
      pdf: { headerMediaLink: 'https://x.test/q.pdf' },
    });
    expect(res.messageId).toBe('m1');
    expect(sendTemplate).toHaveBeenCalledWith({
      to: '9000000000',
      template: { id: 'pdf1' },
      variables: { 'body.1': 'Anita', 'body.2': 'P-1', 'body.3': 'Vastu' },
      headerMediaLink: 'https://x.test/q.pdf',
      idempotencyKey: 'k',
    });
  });

  it('sends only the slots the link template declares', async () => {
    const sendTemplate = vi.fn(async () => ({ wamid: 'w1', messageId: 'm1', deduplicated: false }));
    const listTemplates = vi.fn(async () => [
      {
        ...tpl('link1'),
        variables: ['body.1', 'body.2', 'button.0.1'].map((id) => ({
          id,
          component: id.split('.')[0]!,
          token: '1',
        })),
      },
    ]);
    const m = new WaAgentProposalMessenger(
      { sendTemplate, listTemplates } as unknown as WaAgentClient,
      { id: 'link1' },
    );
    await m.sendLink({
      to: '9000000000',
      firstName: 'Anita',
      number: 'P-1',
      companyName: 'Vastu',
      token: 'a b',
    });
    expect(sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { 'body.1': 'Anita', 'body.2': 'P-1', 'button.0.1': 'a%20b' },
      }),
    );
  });
});
