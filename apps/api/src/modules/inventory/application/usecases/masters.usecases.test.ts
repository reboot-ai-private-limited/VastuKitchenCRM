import { describe, expect, it } from 'vitest';
import { FakeAudit, FakeMasters } from '../testing/fakes.js';
import {
  CreateMasterUseCase,
  ListMastersUseCase,
  UpdateMasterUseCase,
} from './masters.usecases.js';

const actor = { id: 'u1', role: 'ADMIN' };
const setup = () => {
  const repo = new FakeMasters();
  const audit = new FakeAudit();
  return {
    repo,
    audit,
    create: new CreateMasterUseCase(repo, audit),
    update: new UpdateMasterUseCase(repo, audit),
    list: new ListMastersUseCase(repo),
  };
};
const warehouse = { kind: 'warehouse' as const, name: 'Main', shortName: 'MAIN', address: null };

describe('inventory masters', () => {
  it('creates a warehouse and a rack, and names the rack WAREHOUSE/rack', async () => {
    const t = setup();
    const wh = await t.create.execute(actor, warehouse);
    await t.create.execute(actor, {
      kind: 'location',
      name: 'Rack 1',
      warehouseId: wh.id,
      locationType: 'INTERNAL',
    });
    const { items } = await t.list.execute({
      kind: 'location',
      includeArchived: false,
      page: 1,
      pageSize: 20,
      sortOrder: 'desc',
    });
    expect(items.map((i) => i.fullName)).toEqual(['MAIN/Rack 1']);
  });

  it('refuses a location in a missing warehouse', async () => {
    const t = setup();
    await expect(
      t.create.execute(actor, { kind: 'location', name: 'Rack 1', warehouseId: 'nope', locationType: 'INTERNAL' }),
    ).rejects.toThrow(/active warehouse/);
  });

  it('refuses a duplicate GST slab', async () => {
    const t = setup();
    await t.create.execute(actor, { kind: 'gst', name: 'GST 18%', percent: 18 });
    await expect(
      t.create.execute(actor, { kind: 'gst', name: 'Eighteen', percent: 18 }),
    ).rejects.toThrow(/already exists/);
  });

  it('logs create, edit and archive with who did it', async () => {
    const t = setup();
    const wh = await t.create.execute(actor, warehouse);
    await t.update.execute(actor, wh.id, { name: 'Main store' });
    await t.update.execute(actor, wh.id, { archived: true });
    expect(t.audit.lines.map((l) => l.action)).toEqual([
      'master.create',
      'master.update',
      'master.archive',
    ]);
    expect(t.audit.lines.every((l) => l.actor?.id === 'u1')).toBe(true);
  });
});
