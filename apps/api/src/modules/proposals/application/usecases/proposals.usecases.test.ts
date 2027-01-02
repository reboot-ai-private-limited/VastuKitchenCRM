import { describe, expect, it } from 'vitest';
import { buildItems, computeTotals, isExpired } from '../../domain/proposal.entity.js';
import { CreateProposalUseCase } from './createProposal.usecase.js';
import { DuplicateProposalUseCase } from './duplicateProposal.usecase.js';
import { GetPublicProposalUseCase, RecordProposalSeenUseCase } from './publicProposal.usecase.js';
import { GetProposalUseCase, ListProposalsUseCase } from './queries.usecase.js';
import { SendProposalWhatsappUseCase } from './sendProposalWhatsapp.usecase.js';
import { SendProposalUseCase } from './sendProposal.usecase.js';
import { DeleteProposalUseCase, UpdateProposalUseCase } from './updateProposal.usecase.js';
import { FakeMessenger, admin, item, sales1, sales2, world } from '../testing/fakes.js';

const NOW = new Date('2026-11-10T10:00:00Z');

function setup() {
  const w = world(() => NOW);
  return {
    w,
    create: new CreateProposalUseCase(
      w.proposals,
      w.gateway,
      w.numbers,
      w.tokens,
      w.settings,
      w.templates,
      w.now,
    ),
    update: new UpdateProposalUseCase(w.access, w.proposals, w.templates, w.now),
    remove: new DeleteProposalUseCase(w.access, w.proposals),
    send: new SendProposalUseCase(
      w.access,
      w.proposals,
      w.gateway,
      w.links,
      w.views,
      w.settings,
      w.now,
      w.events,
    ),
    duplicate: new DuplicateProposalUseCase(
      w.access,
      w.proposals,
      w.gateway,
      w.numbers,
      w.tokens,
      w.now,
    ),
    getPublic: new GetPublicProposalUseCase(w.proposals, w.directory, w.settings, w.storage, w.now),
    seen: new RecordProposalSeenUseCase(w.proposals, w.gateway, w.events, w.now),
    get: new GetProposalUseCase(w.access, w.views),
    list: new ListProposalsUseCase(w.proposals, w.gateway, w.views),
  };
}
const body = (over = {}) => ({
  leadId: 'lead1',
  title: 'Kitchen',
  kind: 'BROCHURE' as const,
  discount: 0,
  gstPercent: 0 as const,
  items: [item()],
  ...over,
});

describe('totals', () => {
  it('uses whole rupees and rounds a fractional quantity line', () => {
    const items = buildItems([
      { title: 'Granite counter', quantity: 12.5, unitPrice: 1_201 },
      { title: 'Chimney', quantity: 1, unitPrice: 20_000 },
    ]);
    expect(items[0]?.lineTotal).toBe(15_013); // 12.5 × 1201 = 15012.5 → 15013
    expect(computeTotals(items, 5_000)).toEqual({ subtotal: 35_013, taxAmount: 0, total: 30_013 });
  });

  it('refuses a discount larger than the subtotal', () => {
    expect(() => computeTotals(buildItems([item({ unitPrice: 100 })]), 101)).toThrowError(
      /discount/i,
    );
  });

  it('treats validUntil as valid through the end of that day', () => {
    const day = new Date('2026-11-10T00:00:00Z');
    expect(isExpired(day, new Date('2026-11-10T23:00:00Z'))).toBe(false);
    expect(isExpired(day, new Date('2026-11-11T00:00:00Z'))).toBe(true);
    expect(isExpired(null, NOW)).toBe(false);
  });
});

describe('attaching the quotation PDF to the WhatsApp message', () => {
  it('sends the public PDF link as the template header, and refuses it without items or a template', async () => {
    const { FakeMessenger } = await import('../testing/fakes.js');
    const base = setup();
    const messenger = new FakeMessenger();
    const sendWhatsapp = new SendProposalWhatsappUseCase(
      base.send,
      base.w.proposals,
      messenger,
      base.w.settings,
      base.w.views,
      base.w.links,
      base.w.now,
    );
    const p = await base.create.execute(sales1, body({ kind: 'FILES' as const }));
    await sendWhatsapp.execute(sales1, p.id, {
      attachPdf: true,
      template: { id: 'tpl_doc', variables: {} },
    });
    const sent = messenger.sent[0] as unknown as { template?: { headerMediaLink?: string } };
    expect(sent.template?.headerMediaLink).toBe(
      `https://admin.example.com/api/public/proposals/${p.token}/quotation.pdf`,
    );

    // The server's own PDF template is used when the client sends only `attachPdf`.
    await sendWhatsapp.execute(sales1, p.id, { attachPdf: true });
    expect(messenger.sent[1]?.pdf?.headerMediaLink).toBe(
      `https://admin.example.com/api/public/proposals/${p.token}/quotation.pdf`,
    );
    messenger.pdfConfigured = false;
    await expect(sendWhatsapp.execute(sales1, p.id, { attachPdf: true })).rejects.toMatchObject({
      statusCode: 400,
    });

    const none = await base.create.execute(sales1, body({ kind: 'FILES' as const, items: [] }));
    await expect(
      sendWhatsapp.execute(sales1, none.id, {
        attachPdf: true,
        template: { id: 'tpl_doc', variables: {} },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('GST on a built quotation', () => {
  it('adds GST after the discount and makes the grand total the quoted amount for a proposal', async () => {
    const { create, update } = setup();
    const p = await create.execute(
      sales1,
      body({
        kind: 'FILES' as const,
        items: [{ title: 'Base cabinets', quantity: 60, unitPrice: 2_500, unit: 'sq.ft' as const }],
        discount: 10_000,
        gstPercent: 18 as const,
      }),
    );
    // 150000 − 10000 = 140000; 18% = 25200; total 165200
    expect([p.subtotal, p.taxAmount, p.total, p.quotedAmount]).toEqual([
      150_000, 25_200, 165_200, 165_200,
    ]);
    expect(p.items[0]?.unit).toBe('sq.ft');
    const u = await update.execute(sales1, p.id, { gstPercent: 0 });
    expect([u.taxAmount, u.total, u.quotedAmount]).toEqual([0, 140_000, 140_000]);
  });
});

describe('CreateProposalUseCase', () => {
  it('numbers brochures by year, and proposals by customer name and letter', async () => {
    const { create } = setup();
    const b1 = await create.execute(sales1, body());
    const p1 = await create.execute(sales1, body({ kind: 'FILES' as const }));
    const b2 = await create.execute(sales1, body());
    const p2 = await create.execute(sales1, body({ kind: 'FILES' as const }));
    expect([b1.number, b2.number]).toEqual(['VK-BR-2026-0001', 'VK-BR-2026-0002']);
    expect([p1.number, p2.number]).toEqual(['VK-PR-MRSRAODEVI-A', 'VK-PR-MRSRAODEVI-B']);
  });

  it('gives a second customer of the same name a -1 suffix', async () => {
    const { w, create } = setup();
    w.gateway.leads.push({ ...w.gateway.leads[0]!, id: 'lead2', phone: '9876500002' });
    const files = { kind: 'FILES' as const };
    const a = await create.execute(sales1, body(files));
    const b = await create.execute(sales1, body({ ...files, leadId: 'lead2' }));
    const c = await create.execute(sales1, body({ ...files, leadId: 'lead2' }));
    expect([a.number, b.number, c.number]).toEqual([
      'VK-PR-MRSRAODEVI-A',
      'VK-PR-MRSRAODEVI-1-A',
      'VK-PR-MRSRAODEVI-1-B',
    ]);
  });

  it("takes the product types from the lead's interests unless some are chosen", async () => {
    const { create } = setup();
    expect((await create.execute(sales1, body())).productTypes).toEqual(['MODULAR_KITCHEN']);
    const chosen = await create.execute(sales1, body({ productTypes: ['WARDROBE', 'TV_UNIT'] }));
    expect(chosen.productTypes).toEqual(['WARDROBE', 'TV_UNIT']);
  });

  it('snapshots the customer, numbers sequentially, and starts as a draft with default terms', async () => {
    const { w, create } = setup();
    const a = await create.execute(sales1, body());
    const b = await create.execute(sales1, body());
    expect([a.number, b.number]).toEqual(['VK-BR-2026-0001', 'VK-BR-2026-0002']);
    expect(a.status).toBe('DRAFT');
    expect(a.customer).toEqual({
      name: 'Mrs Rao Devi',
      phone: '9876500001',
      city: 'Siliguri',
      siteAddress: null,
    });
    expect(a.terms).toBe('DEFAULT TERMS');
    expect(a.total).toBe(450_000);
    expect(a.token).not.toBe(b.token);
    expect(w.proposals.rows).toHaveLength(2);
  });

  it('refuses a lead the user cannot access, and a past valid-until date', async () => {
    const { create } = setup();
    await expect(create.execute(sales2, body())).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      create.execute(sales1, body({ validUntil: new Date('2026-11-01T00:00:00Z') })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('editing', () => {
  it('recomputes totals when items or the discount change', async () => {
    const { create, update } = setup();
    const p = await create.execute(sales1, body({ discount: 10_000 }));
    const changed = await update.execute(sales1, p.id, { items: [item({ unitPrice: 500_000 })] });
    expect([changed.subtotal, changed.discount, changed.total]).toEqual([500_000, 10_000, 490_000]);
    const onlyDiscount = await update.execute(sales1, p.id, { discount: 0 });
    expect(onlyDiscount.total).toBe(500_000);
  });

  it('clears an optional field with null and refuses a discount above the new subtotal', async () => {
    const { create, update } = setup();
    const p = await create.execute(sales1, body({ notes: 'hello' }));
    expect((await update.execute(sales1, p.id, { notes: null })).notes).toBeNull();
    await expect(update.execute(sales1, p.id, { discount: 999_999_999 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('freezes a sent proposal: it cannot be edited', async () => {
    const { create, update, send } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);
    await expect(update.execute(sales1, p.id, { title: 'Changed' })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('lets only a super admin delete a sent proposal, which removes it for the customer too', async () => {
    const { w, create, remove, send, getPublic } = setup();
    const p = await create.execute(sales1, body());
    const sent = await send.execute(sales1, p.id);
    const token = sent.publicUrl.split('/').pop()!;
    await expect(remove.execute(sales1, p.id)).rejects.toMatchObject({ statusCode: 403 });
    expect(w.proposals.rows).toHaveLength(1);
    await expect(remove.execute(admin, p.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(remove.execute({ ...sales1, isLead: true }, p.id)).rejects.toMatchObject({ statusCode: 403 });
    await remove.execute({ ...admin, isLead: true }, p.id);
    expect(w.proposals.rows).toHaveLength(0);
    await expect(getPublic.execute(token)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('requires a super admin even for a draft owned by the caller', async () => {
    const { w, create, remove } = setup();
    const p = await create.execute(sales1, body());
    await expect(remove.execute(sales1, p.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(remove.execute({ ...admin, isLead: false }, p.id)).rejects.toMatchObject({ statusCode: 403 });
    await remove.execute({ ...admin, isLead: true }, p.id);
    expect(w.proposals.rows).toHaveLength(0);
  });

  it("hides another person's proposals as not found", async () => {
    const { create, update, get } = setup();
    const p = await create.execute(sales1, body());
    await expect(update.execute(sales2, p.id, { title: 'x' })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(get.execute(sales2, p.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(get.execute(admin, p.id)).resolves.toBeDefined();
  });
});

describe('SendProposalUseCase', () => {
  it('marks it sent, tells the lead once, and returns the public and WhatsApp links', async () => {
    const { w, create, send } = setup();
    const p = await create.execute(sales1, body());
    const r = await send.execute(sales1, p.id);

    expect(r.view.proposal.status).toBe('SENT');
    expect(r.publicUrl).toBe(`https://admin.example.com/p/${p.token}`);
    expect(r.whatsappUrl.startsWith('https://wa.me/919876500001?text=')).toBe(true);
    const text = decodeURIComponent(r.whatsappUrl.split('?text=')[1]!);
    expect(text).toBe(
      `Namaste Mrs, here is your brochure VK-BR-2026-0001 from Vaastu Kitchen: ${r.publicUrl}`,
    );
    expect(w.gateway.sent).toEqual([{ leadId: 'lead1', number: 'VK-BR-2026-0001', by: 'sales1' }]);
  });

  it('sending again returns the SAME links and does not touch the lead again', async () => {
    const { w, create, send } = setup();
    const p = await create.execute(sales1, body());
    const first = await send.execute(sales1, p.id);
    const again = await send.execute(sales1, p.id);
    expect(again.publicUrl).toBe(first.publicUrl);
    expect(again.whatsappUrl).toBe(first.whatsappUrl);
    expect(w.gateway.sent).toHaveLength(1);
  });

  it('only exposes the public link once sent', async () => {
    const { create, get, send } = setup();
    const p = await create.execute(sales1, body());
    expect((await get.execute(sales1, p.id)).publicUrl).toBeNull();
    await send.execute(sales1, p.id);
    expect((await get.execute(sales1, p.id)).publicUrl).not.toBeNull();
  });
});

describe('duplicate', () => {
  it('copies a sent proposal into a fresh draft with a new number and link', async () => {
    const { w, create, send, duplicate } = setup();
    const p = await create.execute(sales1, body({ discount: 5_000, notes: 'keep' }));
    await send.execute(sales1, p.id);
    const copy = await duplicate.execute(sales1, p.id);
    expect(copy.status).toBe('DRAFT');
    expect(copy.number).toBe('VK-BR-2026-0002');
    expect(copy.token).not.toBe(p.token);
    expect([copy.total, copy.discount, copy.notes]).toEqual([445_000, 5_000, 'keep']);
    expect([copy.sentAt, copy.firstSeenAt, copy.seenCount]).toEqual([null, null, 0]);
    expect(w.proposals.rows).toHaveLength(2);
  });
});

describe('who counts as a viewer', () => {
  it('does not count signed-in staff, but counts anonymous visitors and customers', async () => {
    const { w, create, send, seen } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);
    const browser = 'Mozilla/5.0 (Linux; Android 14) Chrome/120';

    await seen.execute(p.token, browser, { id: 'admin1', role: 'ADMIN' });
    await seen.execute(p.token, browser, { id: 'sales1', role: 'SALES' });
    expect(w.proposals.rows[0]?.seenCount).toBe(0);
    expect(w.events.seen).toHaveLength(0);

    await seen.execute(p.token, browser, { id: 'cust1', role: 'CUSTOMER' });
    await seen.execute(p.token, browser);
    expect(w.proposals.rows[0]?.seenCount).toBe(2);
    expect(w.events.seen).toHaveLength(1);
  });
});

describe('sent alert', () => {
  it('announces proposal.sent once, on the first send only (a resend is silent)', async () => {
    const { w, create, send } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);
    await send.execute(sales1, p.id);
    expect(w.events.sent).toEqual([
      {
        proposalId: p.id,
        leadId: 'lead1',
        number: 'VK-BR-2026-0001',
        kind: 'BROCHURE',
        sentById: 'sales1',
        customerName: 'Mrs Rao Devi',
      },
    ]);
  });
});

describe('public page and seen tracking', () => {
  it('never shows a draft, and loading the page records nothing', async () => {
    const { w, create, send, getPublic } = setup();
    const p = await create.execute(sales1, body());
    await expect(getPublic.execute(p.token)).rejects.toMatchObject({ statusCode: 404 });
    await send.execute(sales1, p.id);
    const view = await getPublic.execute(p.token);
    expect(view.sentByName).toBe('Ravi');
    expect(view.sentByPhone).toBe('9876543210');
    expect(w.proposals.rows[0]?.seenCount).toBe(0);
    expect(w.events.seen).toHaveLength(0);
  });

  it('adds bounded active time only for opened brochures without extra opens or alerts', async () => {
    const { w, create, send, seen } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);
    const tick = (seconds: number) => seen.execute(p.token, 'Safari', undefined, seconds);
    await tick(10);
    expect(w.proposals.rows[0]?.seenCount).toBe(0);
    await seen.execute(p.token, 'Safari');
    await seen.execute(p.token, 'Safari', sales1, 10);
    await seen.execute(p.token, 'preview', undefined, 10);
    for (const seconds of [-2, 1.5, 16, 15, 4]) await tick(seconds);
    expect(w.proposals.rows[0]?.activeSeconds).toBe(19);
    expect(w.proposals.rows[0]?.seenCount).toBe(1);
    expect(w.events.seen).toHaveLength(1);
  });

  it('the first view writes the timeline and fires proposal.seen once; later views only count', async () => {
    const { w, create, send, seen } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);

    await seen.execute(p.token, 'Mozilla/5.0 (Linux; Android 14) Chrome/120');
    await seen.execute(p.token, 'Mozilla/5.0 (iPhone) Safari');
    await seen.execute(p.token, 'Mozilla/5.0 (Windows) Edge');

    expect(w.proposals.rows[0]?.seenCount).toBe(3);
    expect(w.gateway.seen).toEqual([{ leadId: 'lead1', number: 'VK-BR-2026-0001' }]);
    expect(w.events.seen).toEqual([
      {
        proposalId: p.id,
        leadId: 'lead1',
        number: 'VK-BR-2026-0001',
        kind: 'BROCHURE',
        sentById: 'sales1',
        customerName: 'Mrs Rao Devi',
      },
    ]);
  });

  it.each([
    'WhatsApp link preview facebookexternalhit/1.1',
    'Mozilla/5.0 (compatible; Googlebot/2.1)',
    'curl/8.0.1',
    'Slackbot-LinkExpanding 1.0',
  ])('ignores link-preview and bot traffic: %s', async (agent) => {
    const { w, create, send, seen } = setup();
    const p = await create.execute(sales1, body());
    await send.execute(sales1, p.id);
    await seen.execute(p.token, agent);
    expect(w.proposals.rows[0]?.seenCount).toBe(0);
    expect(w.events.seen).toHaveLength(0);
  });

  it('is silent for an unknown token or a draft', async () => {
    const { w, create, seen } = setup();
    const p = await create.execute(sales1, body());
    await expect(seen.execute('no-such-token-xxxxxxxxxxxx', 'Chrome')).resolves.toBeUndefined();
    await expect(seen.execute(p.token, 'Chrome')).resolves.toBeUndefined();
    expect(w.events.seen).toHaveLength(0);
  });

  it('flags an expired proposal but still serves it', async () => {
    let t = NOW;
    const w = world(() => t);
    const create = new CreateProposalUseCase(
      w.proposals,
      w.gateway,
      w.numbers,
      w.tokens,
      w.settings,
      w.templates,
      () => t,
    );
    const send = new SendProposalUseCase(
      w.access,
      w.proposals,
      w.gateway,
      w.links,
      w.views,
      w.settings,
      () => t,
    );
    const getPublic = new GetPublicProposalUseCase(
      w.proposals,
      w.directory,
      w.settings,
      w.storage,
      () => t,
    );
    const p = await create.execute(sales1, body({ validUntil: new Date('2026-11-12T00:00:00Z') }));
    await send.execute(sales1, p.id);
    expect((await getPublic.execute(p.token)).isExpired).toBe(false);
    t = new Date('2026-11-13T00:00:00Z');
    expect((await getPublic.execute(p.token)).isExpired).toBe(true);
  });
});

describe('ListProposalsUseCase', () => {
  it('limits Sales to what they made, unless filtering by a lead they can access', async () => {
    const { w, create, list } = setup();
    await create.execute(sales1, body());
    await create.execute(admin, body());
    const own = await list.execute(sales1, { page: 1, pageSize: 20 });
    expect(own.items.every((v) => v.proposal.createdById === 'sales1')).toBe(true);
    expect(own.total).toBe(1);

    const forLead = await list.execute(sales1, { page: 1, pageSize: 20, leadId: 'lead1' });
    expect(forLead.total).toBe(2);
    expect(w.proposals.lastFilter?.createdById).toBeUndefined();

    await expect(
      list.execute(sales2, { page: 1, pageSize: 20, leadId: 'lead1' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect((await list.execute(admin, { page: 1, pageSize: 20 })).total).toBe(2);
  });

  it('forwards the kind filter (FILES vs BROCHURE)', async () => {
    const { create, list } = setup();
    await create.execute(sales1, body({ kind: 'BROCHURE' }));
    await create.execute(sales1, {
      leadId: 'lead1',
      kind: 'FILES',
      items: [],
      discount: 0,
      quotedAmount: 300000,
      gstPercent: 0 as const,
    });
    const filesOnly = await list.execute(sales1, { page: 1, pageSize: 20, kind: 'FILES' });
    expect(filesOnly.total).toBe(1);
    expect(filesOnly.items[0]?.proposal.kind).toBe('FILES');
    const brochuresOnly = await list.execute(sales1, { page: 1, pageSize: 20, kind: 'BROCHURE' });
    expect(brochuresOnly.total).toBe(1);
    expect(brochuresOnly.items[0]?.proposal.kind).toBe('BROCHURE');
  });
});

describe('sending on WhatsApp', () => {
  function withMessenger() {
    const base = setup();
    const messenger = new FakeMessenger();
    const sendWhatsapp = new SendProposalWhatsappUseCase(
      base.send,
      base.w.proposals,
      messenger,
      base.w.settings,
      base.w.views,
      base.w.links,
      base.w.now,
    );
    return { ...base, messenger, sendWhatsapp };
  }

  it("freezes a draft, sends the template to the lead's number, and records the send", async () => {
    const { w, create, messenger, sendWhatsapp } = withMessenger();
    const p = await create.execute(sales1, body());
    const r = await sendWhatsapp.execute(sales1, p.id, {});
    expect(r.delivery).toBe('sent');
    expect(r.sentTo).toBe(w.proposals.rows[0]!.customer.phone);
    expect(w.proposals.rows[0]?.status).toBe('SENT');
    expect(messenger.sent).toHaveLength(1);
    expect(messenger.sent[0]).toMatchObject({
      to: r.sentTo,
      firstName: 'Mrs',
      number: p.number,
      token: p.token,
    });
    expect(w.proposals.rows[0]?.whatsappSends).toMatchObject([
      { to: r.sentTo, byId: 'sales1', messageId: 'msg1' },
    ]);
  });

  it("sends to another number when asked, and leaves the lead and the proposal's own number alone", async () => {
    const { w, create, messenger, sendWhatsapp } = withMessenger();
    const p = await create.execute(sales1, body());
    const own = w.proposals.rows[0]!.customer.phone;
    const r = await sendWhatsapp.execute(sales1, p.id, { phone: '9811100077' });
    expect(r.sentTo).toBe('9811100077');
    expect(messenger.sent[0]?.to).toBe('9811100077');
    expect(w.proposals.rows[0]?.customer.phone).toBe(own);
    expect(w.gateway.leads[0]?.phone).toBe('9876500001');
  });

  it('passes a request id on as the idempotency key, so a double click sends once', async () => {
    const { create, messenger, sendWhatsapp } = withMessenger();
    const p = await create.execute(sales1, body());
    await sendWhatsapp.execute(sales1, p.id, { requestId: 'click-12345' });
    expect(messenger.sent[0]?.idempotencyKey).toBe(`proposal-${p.id}-click-12345`);
  });

  it('can be sent again later (a resend), adding to the record', async () => {
    const { w, create, sendWhatsapp } = withMessenger();
    const p = await create.execute(sales1, body());
    await sendWhatsapp.execute(sales1, p.id, {});
    await sendWhatsapp.execute(sales1, p.id, { phone: '9811100077' });
    expect(w.proposals.rows[0]?.whatsappSends.map((s) => s.to)).toHaveLength(2);
  });

  it('when WhatsApp is not set up, still freezes and says to use the manual link', async () => {
    const { w, create, messenger, sendWhatsapp } = withMessenger();
    messenger.configured = false;
    const p = await create.execute(sales1, body());
    const r = await sendWhatsapp.execute(sales1, p.id, {});
    expect(r.delivery).toBe('not_configured');
    expect(r.whatsappUrl).toContain('wa.me');
    expect(w.proposals.rows[0]?.status).toBe('SENT');
    expect(messenger.sent).toHaveLength(0);
  });

  it('when WhatsApp fails, the proposal stays frozen and nothing is recorded as sent', async () => {
    const { w, create, messenger, sendWhatsapp } = withMessenger();
    messenger.fail = true;
    const p = await create.execute(sales1, body());
    await expect(sendWhatsapp.execute(sales1, p.id, {})).rejects.toMatchObject({
      statusCode: 503,
    });
    expect(w.proposals.rows[0]?.status).toBe('SENT');
    expect(w.proposals.rows[0]?.whatsappSends).toHaveLength(0);
  });

  it("a Sales person cannot send another person's lead's proposal", async () => {
    const { create, sendWhatsapp } = withMessenger();
    const p = await create.execute(sales1, body());
    await expect(sendWhatsapp.execute(sales2, p.id, {})).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('brochures and file proposals', () => {
  it('a proposal holds named files and a quoted amount; a brochure has no price', async () => {
    const { w, create } = setup();
    const files = new (await import('./proposalFiles.usecase.js')).ProposalFilesUseCases(
      new (await import('../services/proposalSupport.js')).ProposalAccess(w.proposals, w.gateway),
      w.proposals,
      w.storage,
      w.views,
    );
    const brochure = await create.execute(sales1, body({ items: [] }));
    expect(brochure.kind).toBe('BROCHURE');
    expect(brochure.total).toBe(0);
    const p = await create.execute(sales1, {
      leadId: 'lead1',
      kind: 'FILES',
      items: [],
      discount: 0,
      quotedAmount: 450000,
      gstPercent: 0 as const,
    });
    expect(p).toMatchObject({ kind: 'FILES', quotedAmount: 450000, title: 'Design proposal' });
    await expect(
      files.add(sales1, p.id, { name: 'x', kind: 'IMAGE', publicId: 'test/proposals/other/x' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    let v = await files.add(sales1, p.id, {
      name: 'Kitchen 3D view',
      kind: 'IMAGE',
      publicId: `test/proposals/${p.id}/a`,
    });
    v = await files.add(sales1, p.id, {
      name: 'Quotation',
      kind: 'PDF',
      publicId: `test/proposals/${p.id}/b`,
      format: 'pdf',
    });
    expect(v.files.map((f) => f.name)).toEqual(['Kitchen 3D view', 'Quotation']);
    v = await files.rename(sales1, p.id, v.files[0]!.id, 'Kitchen render');
    v = await files.remove(sales1, p.id, v.files[1]!.id);
    expect(v.files.map((f) => f.name)).toEqual(['Kitchen render']);
  });
});

describe('which proposal converted the lead', () => {
  const files = { kind: 'FILES' as const };
  const sentAt = (day: number) => new Date(Date.UTC(2026, 0, day));

  it('marks the latest sent proposal, never a draft, and can take the mark back', async () => {
    const { w, create } = setup();
    const a = await create.execute(sales1, body(files));
    const b = await create.execute(sales1, body(files));
    const draft = await create.execute(sales1, body(files));
    await w.proposals.markSent(a.id, sentAt(1), 'sales1');
    await w.proposals.markSent(b.id, sentAt(2), 'sales1');

    await w.proposals.markConverted('lead1', sentAt(3));
    await w.proposals.markConverted('lead1', sentAt(4));
    expect([a.convertedAt, b.convertedAt, draft.convertedAt]).toEqual([null, sentAt(3), null]);

    await w.proposals.unmarkConverted('lead1');
    expect(b.convertedAt).toBeNull();
  });
});

describe('final estimate proposals', () => {
  const input = {
    ...body(), kind: 'FILES' as const, items: [],
    estimate: { id: 'final1', publicIds: ['quote'] },
  };

  it('includes only reviewed files from this lead and keeps the proposal a draft', async () => {
    const { create, w } = setup();
    w.gateway.getFinalEstimate = async (actor, leadId, id) => {
      expect([actor.id, leadId, id]).toEqual([sales1.id, 'lead1', 'final1']);
      return ['quote', 'internal'].map((publicId) => ({
        publicId, fileName: publicId + '.pdf', kind: 'FILE', resourceType: 'raw',
        bytes: 250, format: null,
      }));
    };
    const proposal = await create.execute(sales1, input);
    expect(proposal.status).toBe('DRAFT');
    expect(proposal.files).toEqual([
      expect.objectContaining({ publicId: 'quote', kind: 'PDF', resourceType: 'raw' }),
    ]);
    expect(w.gateway.sent).toHaveLength(0);
  });

  it('rejects unavailable files and brochure requests', async () => {
    const { create } = setup();
    await expect(create.execute(sales1, input)).rejects.toThrow(/final estimate/);
    await expect(create.execute(sales1, { ...input, kind: 'BROCHURE' })).rejects.toThrow();
  });
});
