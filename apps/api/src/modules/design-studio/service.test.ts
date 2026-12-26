import { describe, expect, it } from 'vitest';
import type { GenerateAiDesignBodyDto } from '@vastu/contracts';
import { GeminiImageGenerator } from './gemini.js';
import { OpenAiImageGenerator } from './openai.js';
import { DesignStudioService } from './service.js';
import type { DesignStore } from './store.js';

const lead = 'a'.repeat(24);
const actor = { id: 'b'.repeat(24), role: 'SALES' as const };
const input: GenerateAiDesignBodyDto = {
  choices: { productType: 'WARDROBE', colour: 'Beige' },
  references: [],
  refine: false,
  count: 2,
};
const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const picture = {
  candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'QUJD' } }] } }],
};

describe('DesignStudioService.save', () => {
  const save = {
    image: { mimeType: 'image/jpeg' as const, data: 'QUJD' },
    choices: { productType: 'WARDROBE' },
    model: 'm',
    prompt: 'p',
  };
  const make = (status: number) => {
    const added: { publicId: string }[] = [];
    const service = new DesignStudioService({
      store: {
        add: async (d: { publicId: string }) => {
          added.push(d);
          return { ...d, id: '1', leadId: lead, createdById: actor.id, createdAt: new Date() };
        },
      } as unknown as DesignStore,
      storage: {
        rootFolder: 'r',
        signImageUpload: () => ({ url: 'https://s3', fields: {}, fileField: 'file', publicId: 'r/x' }),
        fileUrls: () => ({ url: 'u', downloadUrl: 'd' }),
      } as never,
      leads: { getLead: async () => ({ name: 'A' }) as never },
      identity: { getUserSummaries: async () => [] },
      productTypes: async () => [],
      whatsapp: {} as never,
      templateId: null,
      companyName: async () => 'Co',
      generator: null,
      dailyLimit: 1,
      fetchFn: (async () => new Response(null, { status })) as typeof fetch,
    });
    return { service, added };
  };

  it('uploads the picture and records it', async () => {
    const { service, added } = make(204);
    await service.save(actor, lead, save);
    expect(added[0]!.publicId).toBe('r/x');
  });

  it('records nothing when storage refuses the upload', async () => {
    const { service, added } = make(403);
    await expect(service.save(actor, lead, save)).rejects.toThrow(/Could not save/);
    expect(added).toHaveLength(0);
  });
});

function setup(fetchFn: typeof fetch, dailyLimit = 10) {
  const runs = new Map<string, number>();
  const store = {
    addRun: async (r: { images: number }) => {
      runs.set(String(runs.size), r.images);
      return String(runs.size - 1);
    },
    setRunImages: async (id: string, n: number) => void runs.set(id, n),
    removeRun: async (id: string) => void runs.delete(id),
    imagesSince: async () => [...runs.values()].reduce((a, b) => a + b, 0),
  } as unknown as DesignStore;
  const service = new DesignStudioService({
    store,
    storage: {} as never,
    leads: { getLead: async () => ({}) as never },
    identity: { getUserSummaries: async () => [] },
    productTypes: async () => [{ key: 'WARDROBE', name: 'Wardrobe' }],
    whatsapp: {} as never,
    templateId: null,
    companyName: async () => 'Co',
    generator: new GeminiImageGenerator('k', 'm', fetchFn),
    dailyLimit,
  });
  return { service, runs };
}

describe('DesignStudioService.generate', () => {
  it('returns the pictures and builds the prompt from the product type and choices', async () => {
    const { service } = setup(reply(200, picture));
    const out = await service.generate(actor, lead, input);
    expect(out.images).toHaveLength(2);
    expect(out.prompt).toContain('Product: Wardrobe');
    expect(out.prompt).toContain('Main colour: Beige');
  });

  it('does not count a run that produced nothing, and explains a quota error', async () => {
    const { service, runs } = setup(reply(429, { error: { message: 'quota' } }));
    await expect(service.generate(actor, lead, input)).rejects.toThrow(/billing/);
    expect(runs.size).toBe(0);
  });

  it('stops at the daily limit before calling the model', async () => {
    let calls = 0;
    const { service } = setup((async () => {
      calls++;
      return new Response('{}');
    }) as typeof fetch, 1);
    await expect(service.generate(actor, lead, input)).rejects.toThrow(/limit/);
    expect(calls).toBe(0);
  });
});

describe('OpenAiImageGenerator', () => {
  it('generates from words, and edits when pictures are attached', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const generator = new OpenAiImageGenerator('k', 'm', 'https://x/v1', (async (url, init) => {
      calls.push({ url: String(url), body: init?.body });
      return new Response(JSON.stringify({ data: [{ b64_json: 'QUJD' }] }));
    }) as typeof fetch);
    await generator.generate('p', []);
    const out = await generator.generate('p', [{ mimeType: 'image/jpeg', data: 'QUJD' }]);
    expect(calls.map((c) => c.url)).toEqual(['https://x/v1/images/generations', 'https://x/v1/images/edits']);
    expect((calls[1]!.body as FormData).getAll('image[]')).toHaveLength(1);
    expect(out).toEqual({ mimeType: 'image/jpeg', data: 'QUJD' });
  });
});

describe('DesignStudioService.send and remove', () => {
  const admin = { id: 'c'.repeat(24), role: 'ADMIN' as const };
  const make = (over: { phone?: string | null; templateId?: string | null; refuse?: boolean } = {}) => {
    const sent: Record<string, unknown>[] = [];
    const marked: unknown[] = [];
    const removed: string[] = [];
    const lead_ = { name: 'Priya Sharma', phone: over.phone === undefined ? '+919800000001' : over.phone };
    const service = new DesignStudioService({
      store: {
        find: async () => ({ id: '1', leadId: lead, publicId: 'r/x', choices: { productType: 'WARDROBE' }, createdById: actor.id, createdAt: new Date() }),
        markSent: async (_: string, r: unknown) => void marked.push(r),
        remove: async (id: string) => void removed.push(id),
      } as unknown as DesignStore,
      storage: { fileUrls: () => ({ url: 'https://s3/x', downloadUrl: 'd' }), deleteAsset: async () => {} } as never,
      leads: { getLead: async () => lead_ as never },
      identity: { getUserSummaries: async () => [] },
      productTypes: async () => [{ key: 'WARDROBE', name: 'Wardrobe' }],
      whatsapp: {
        startConversation: async (_: unknown, body: Record<string, unknown>) => {
          if (over.refuse) throw new Error('No lead with that number is assigned to you.');
          sent.push(body);
          return { outcome: 'sent', conversation: { customerPhone: body['phone'] } } as never;
        },
      },
      templateId: over.templateId === undefined ? 'tpl' : over.templateId,
      companyName: async () => 'Vaastu Kitchen',
      generator: null,
      dailyLimit: 1,
    });
    return { service, sent, marked, removed };
  };
  const req = { requestId: 'request-1' };

  it('sends the picture to the lead with the template values and records it', async () => {
    const t = make();
    const dto = await t.service.send(actor, lead, '1', req);
    expect(t.sent[0]).toMatchObject({
      phone: '+919800000001',
      templateId: 'tpl',
      headerMediaLink: 'https://s3/x',
      variables: { 'body.1': 'Priya', 'body.2': 'Wardrobe', 'body.3': 'Vaastu Kitchen' },
    });
    expect(dto.sentTo).toBe('+919800000001');
    expect(t.marked).toHaveLength(1);
  });

  it('lets only an Admin use another number', async () => {
    const t = make({ phone: null });
    await expect(t.service.send(actor, lead, '1', { ...req, phone: '+919800000002' })).rejects.toThrow(/Admin/);
    await expect(t.service.send(actor, lead, '1', req)).rejects.toThrow(/no phone/);
    expect((await t.service.send(admin, lead, '1', { ...req, phone: '+919800000002' })).sentTo).toBe('+919800000002');
  });

  it('records nothing without a template or when WhatsApp refuses', async () => {
    await expect(make({ templateId: null }).service.send(actor, lead, '1', req)).rejects.toThrow(/not set up/);
    const t = make({ refuse: true });
    await expect(t.service.send(actor, lead, '1', req)).rejects.toThrow(/assigned/);
    expect(t.marked).toHaveLength(0);
  });

  it('lets only the maker or an Admin delete', async () => {
    const t = make();
    await expect(t.service.remove({ id: 'd'.repeat(24), role: 'SALES' }, lead, '1')).rejects.toThrow(/Admin/);
    await t.service.remove(actor, lead, '1');
    await t.service.remove(admin, lead, '1');
    expect(t.removed).toHaveLength(2);
  });
});
