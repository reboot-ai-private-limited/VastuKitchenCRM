import { describe, expect, it } from 'vitest';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import { LeadAccess } from '../services/leadAccess.js';
import { LeadViewBuilder } from '../services/leadViews.js';
import { AssignLeadUseCase } from './assignLead.usecase.js';
import { ChangeLeadStatusUseCase } from './changeLeadStatus.usecase.js';
import { EstimatorCandidatesUseCase, SetEstimatorsUseCase } from './estimators.usecase.js';
import { ListLeadsUseCase } from './listLeads.usecase.js';
import { LeadTeamUseCase } from './team.usecase.js';
import { addLead, admin, world } from '../testing/fakes.js';

const measureLead = { id: 'meas9', role: 'MEASUREMENT' as const, isLead: true };
const measurer = { id: 'meas1', role: 'MEASUREMENT' as const };
const estHead = { id: 'esthead', role: 'ESTIMATION' as const, isLead: true };
const page = { page: 1, pageSize: 20 };

/** `on` is the two Settings switches; flip it to see the change at once. */
function setup(on = true) {
  const w = world();
  const settings = { on };
  const lookup = async () => settings.on;
  const access = new LeadAccess(w.leads, undefined, lookup);
  const views = new LeadViewBuilder(w.directory, async () => 2, w.now, lookup);
  const team = new LeadTeamUseCase(access, w.leads, w.activities, w.directory, w.events, views);
  return {
    w,
    settings,
    access,
    team,
    list: new ListLeadsUseCase(
      w.leads,
      views,
      async () => 2,
      createBusinessClock('Asia/Kolkata'),
      undefined,
      undefined,
      lookup,
    ),
    estimators: new SetEstimatorsUseCase(access, w.leads, w.directory, w.events, views),
    candidates: new EstimatorCandidatesUseCase(w.directory, access),
    change: new ChangeLeadStatusUseCase(
      access,
      w.leads,
      w.activities,
      w.directory,
      w.events,
      views,
      undefined,
      team,
    ),
    assign: new AssignLeadUseCase(w.leads, w.activities, w.directory, w.events, views),
  };
}

describe('team lead switch', () => {
  it('only Estimation heads see owned leads before assignment even with both switches on', async () => {
    const t = setup();
    const lead = await addLead(t.w);
    await expect(t.access.load(lead.id, estHead)).resolves.toBeDefined();
    expect((await t.list.execute(estHead, page)).items.map((v) => v.lead.id)).toEqual([lead.id]);
    await expect(t.access.load(lead.id, measureLead)).rejects.toMatchObject({ statusCode: 404 });
    expect((await t.list.execute(measureLead, page)).items).toEqual([]);
    await expect(t.access.load(lead.id, measurer)).rejects.toMatchObject({ statusCode: 404 });
    const view = await t.team.add(admin, lead.id, { userId: 'meas1', part: 'MEASUREMENT' });
    expect(view.teamLeadsCannotAssign).toEqual([]);
    await expect(t.access.load(lead.id, measurer)).resolves.toBeDefined();
    await t.estimators.execute(estHead, lead.id, { userIds: ['est1'] });
  });

  it('keeps unassigned, lost and invalid leads closed', async () => {
    const t = setup();
    const hidden = [
      await addLead(t.w, { assignedToId: null }),
      await addLead(t.w, { status: 'LOST', phone: '9876500002' }),
      await addLead(t.w, { status: 'INVALID_DATA', phone: '9876500003' }),
    ];
    for (const lead of hidden)
      await expect(t.access.load(lead.id, measureLead)).rejects.toMatchObject({ statusCode: 404 });
    expect((await t.list.execute(measureLead, page)).items).toEqual([]);
  });

  it('off: no early view, and the team lead adds nobody even from the stage view', async () => {
    const t = setup(false);
    const early = await addLead(t.w);
    await expect(t.access.load(early.id, measureLead)).rejects.toMatchObject({ statusCode: 404 });
    expect((await t.list.execute(measureLead, page)).items).toEqual([]);

    const later = await addLead(t.w, { status: 'MEASUREMENT_DONE', phone: '9876500004' });
    await expect(t.access.load(later.id, measureLead)).rejects.toMatchObject({ statusCode: 404 });
    later.members.push({ userId: measureLead.id, part: 'MEASUREMENT', addedById: admin.id, addedAt: new Date() });
    await expect(t.access.load(later.id, measureLead)).resolves.toBeDefined();
    await expect(
      t.team.add(measureLead, later.id, { userId: 'meas1', part: 'MEASUREMENT' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      t.estimators.execute(estHead, later.id, { userIds: ['est1'] }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(t.candidates.execute(estHead)).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      t.change.execute(measureLead, later.id, {
        status: 'MEASUREMENT_SCHEDULED',
        scheduledAt: new Date(),
        measurerId: 'meas1',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    // Admin still assigns, and the person stays when the lead looks at it.
    const view = await t.team.add(admin, later.id, { userId: 'meas1', part: 'MEASUREMENT' });
    expect(view.teamLeadsCannotAssign).toEqual(['MEASUREMENT', 'ESTIMATION']);
    await expect(t.team.remove(measureLead, later.id, 'meas1')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('marks only the first owner of a lead, so the team leads are alerted once', async () => {
    const t = setup();
    const lead = await addLead(t.w, { assignedToId: null });
    await t.assign.execute(admin, lead.id, { userId: 'sales1' });
    await t.assign.execute(admin, lead.id, { userId: 'sales2' });
    expect(t.w.events.assigned.map((e) => e.firstOwner)).toEqual([true, false]);
  });
});
