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
      leads: { getLead: async () => ({}) as never },
      identity: { getUserSummaries: async () => [] },
      productTypes: async () => [],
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
