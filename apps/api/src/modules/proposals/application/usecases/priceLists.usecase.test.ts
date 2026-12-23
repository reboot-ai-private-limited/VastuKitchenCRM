import { type DEFAULT_PRICE_LISTS, priceWith, savePriceListBodySchema } from '@vastu/contracts';
import { describe, expect, it } from 'vitest';
import type { PriceListStorePort } from '../../domain/priceList.store.port.js';
import { PriceListUseCases } from './priceLists.usecase.js';

function setup() {
  const lists = new Map<string, (typeof DEFAULT_PRICE_LISTS)[number]>();
  const store: PriceListStorePort = {
    findAll: async () => [...lists.values()],
    insertMissing: async (all) => all.forEach((l) => lists.set(l.id, lists.get(l.id) ?? l)),
    save: async (l) => void lists.set(l.id, l),
    choices: async () => null,
    saveChoices: async () => {},
  };
  return new PriceListUseCases(store, { rootFolder: 'root' } as never, () => 'new-id');
}

describe('cubicle price lists', () => {
  it('starts with lists the Admin could have saved', async () => {
    const all = await setup().list();
    expect(all.map((l) => l.name)).toEqual(['India', 'Bhutan B2B', 'Bhutan B2C']);
    for (const { id: _id, ...body } of all) savePriceListBodySchema.parse(body);
    expect(all[0]!.adjustments.filter((a) => a.mm === 18)).toHaveLength(2);
  });

  it('allows one live list per country and type', async () => {
    const uc = setup();
    const { id: _id, ...india } = (await uc.list())[0]!;
    await expect(uc.create(india)).rejects.toMatchObject({ statusCode: 409 });
    await expect(uc.create({ ...india, segment: 'B2B' })).resolves.toMatchObject({ id: 'new-id' });
  });

  it('adds and takes off options without going below zero', () => {
    expect(priceWith({ rate: 16500 }, [{ amount: 4000 }, { amount: -2000 }])).toBe(18500);
    expect(priceWith({ rate: 2000 }, [{ amount: -6000 }])).toBe(0);
  });
});
