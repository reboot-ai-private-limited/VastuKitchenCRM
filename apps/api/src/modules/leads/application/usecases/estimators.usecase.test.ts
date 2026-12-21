import { describe, expect, it } from 'vitest';
import { ChangeLeadStatusUseCase } from './changeLeadStatus.usecase.js';
import { SetEstimatorsUseCase } from './estimators.usecase.js';
import { ListLeadsUseCase } from './listLeads.usecase.js';
import { addLead, admin, sales1, world } from '../testing/fakes.js';

const est1 = { id: 'est1', role: 'ESTIMATION' as const };
const est2 = { id: 'est2', role: 'ESTIMATION' as const };
const estHead = { id: 'esthead', role: 'ESTIMATION' as const, isLead: true };
const salesLead = { id: 'sl', role: 'SALES' as const, isLead: true };

function setup() {
  const w = world();
  const clock = { at: () => new Date(), dateOf: () => '2026-12-01' } as never;
  return {
    w,
    set: new SetEstimatorsUseCase(w.access, w.leads, w.directory, w.events, w.views),
    list: new ListLeadsUseCase(w.leads, w.views, async () => 2, clock),
    change: new ChangeLeadStatusUseCase(
      w.access,
      w.leads,
      w.activities,
      w.directory,
      w.events,
      w.views,
    ),
  };
}
const page = { page: 1, pageSize: 20 } as never;

describe('lead estimators', () => {
  it('Admin, Sales leader or Estimation head assign them; plain staff cannot', async () => {
    const { w, set } = setup();
    const lead = await addLead(w, { status: 'MEASUREMENT_DONE' });
    await expect(set.execute(sales1, lead.id, { userIds: ['est1'] })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(set.execute(est1, lead.id, { userIds: ['est1'] })).rejects.toMatchObject({
      statusCode: 403,
    });
    const v = await set.execute(salesLead, lead.id, { userIds: ['est1', 'est2'], leadId: 'est2' });
    expect(v.estimators.map((e) => [e.id, e.lead])).toEqual([
      ['est2', true],
      ['est1', false],
    ]);
    expect(w.events.estimators[0]?.userIds).toEqual(['est1', 'est2']);
    await expect(set.execute(admin, lead.id, { userIds: ['sales1'] })).rejects.toMatchObject({
      statusCode: 400,
    });
    w.directory.users.push({ id: 'est-off', name: 'Inactive Est', role: 'ESTIMATION', active: false });
    await expect(set.execute(admin, lead.id, { userIds: ['est-off'] })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(set.execute(estHead, lead.id, { userIds: ['est1'] })).resolves.toBeDefined();
  });

  it('prevents non-admin roles including leads with scope all from reverting WON leads', async () => {
    const { w, change } = setup();
    const won = await addLead(w, { status: 'WON' });
    await expect(change.execute(salesLead, won.id, { status: 'CONTACTED' })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      change.execute(admin, won.id, { status: 'CONTACTED' }),
    ).resolves.toBeDefined();
  });

  it('an estimator sees and lists only their leads, and may move only the estimate stages', async () => {
    const { w, set, list, change } = setup();
    const mine = await addLead(w, { status: 'MEASUREMENT_DONE', phone: '9811111111' });
    const other = await addLead(w, { status: 'MEASUREMENT_DONE', phone: '9822222222' });
    await set.execute(admin, mine.id, { userIds: ['est1'] });

    const { items } = await list.execute(est1, page);
    expect(items.map((v) => v.lead.id)).toEqual([mine.id]);
    expect((await list.execute(est2, page)).items).toEqual([]);
    await expect(w.access.load(other.id, est1)).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      change.execute(est1, mine.id, { status: 'DESIGN_ESTIMATE_DONE' }),
    ).resolves.toBeDefined();
    await expect(change.execute(est1, mine.id, { status: 'WON' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('the Estimation head sees the whole design pipeline', async () => {
    const { w, list } = setup();
    await addLead(w, { status: 'MEASUREMENT_DONE', phone: '9811111111' });
    // Nobody owns it yet, so it is not handed to the team lead either.
    await addLead(w, { status: 'NEW', phone: '9822222222', assignedToId: null });
    const { items } = await list.execute(estHead, page);
    expect(items.map((v) => v.lead.status)).toEqual(['MEASUREMENT_DONE']);
  });
});
