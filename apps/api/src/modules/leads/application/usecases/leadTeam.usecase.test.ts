import { leadCoordinatesSchema } from '@vastu/contracts';
import { UpdateLeadCoordinatesUseCase } from './updateLeadCoordinates.usecase.js';
import { describe, expect, it } from 'vitest';
import { changeLeadStatusBodySchema } from '@vastu/contracts';
import { LeadProgress } from '../services/leadProgress.js';
import { ChangeLeadStatusUseCase } from './changeLeadStatus.usecase.js';
import { workFolder, CompleteLeadDesignUseCase, ListLeadDesignsUseCase, SetMeasurementDeletedUseCase } from './designs.usecase.js';
import { ListLeadsUseCase } from './listLeads.usecase.js';
import { RecordCallUseCase } from './calls.usecase.js';
import { RecordVisitUseCase } from './visits.usecase.js';
import { LeadTeamUseCase } from './team.usecase.js';
import { createBusinessClock } from '@/shared/time/businessClock.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { FakeWork, addLead, world } from '../testing/fakes.js';

const admin = { id: 'admin1', role: 'ADMIN' as const };
const owner = { id: 'sales1', role: 'SALES' as const };
const otherSales = { id: 'sales2', role: 'SALES' as const };
const designer = { id: 'designer1', role: 'DESIGNER' as const };
const designLead = { id: 'designer2', role: 'DESIGNER' as const, isLead: true };
const measurer = { id: 'meas1', role: 'MEASUREMENT' as const };
const measureLead = { id: 'meas9', role: 'MEASUREMENT' as const, isLead: true };
const tech = { id: 'tech1', role: 'TECHNICIAN' as const };
const page = { page: 1, pageSize: 20 };

const storage = { rootFolder: 'root' } as unknown as StoragePort;

function setup() {
  const w = world();
  const progress = new LeadProgress(w.leads, w.activities, w.events);
  const team = new LeadTeamUseCase(
    w.access,
    w.leads,
    w.activities,
    w.directory,
    w.events,
    w.views,
    undefined,
    progress,
  );
  const change = new ChangeLeadStatusUseCase(
    w.access,
    w.leads,
    w.activities,
    w.directory,
    w.events,
    w.views,
    undefined,
    team,
  );
  const work = new FakeWork();
  const add = new CompleteLeadDesignUseCase(
    w.access,
    w.leads,
    work,
    w.activities,
    w.directory,
    w.events,
    storage,
    10,
    undefined,
    progress,
  );
  const listWork = new ListLeadDesignsUseCase(w.access, work, w.directory);
  const visit = new RecordVisitUseCase(
    w.access,
    w.visits,
    w.activities,
    w.directory,
    undefined,
    10,
    undefined,
    progress,
  );
  const list = new ListLeadsUseCase(
    w.leads,
    w.views,
    async () => 2,
    createBusinessClock('Asia/Kolkata'),
  );
  return { w, team, change, add, listWork, visit, list, work, deletion: new SetMeasurementDeletedUseCase(w.access, work) };
}

const statusOf = (w: ReturnType<typeof world>) => w.leads.rows[0]?.status;

describe('lead team', () => {
  it('anyone put on a lead sees it and gets told; others do not see it', async () => {
    const { w, team, list } = setup();
    const lead = await addLead(w);
    await expect(w.access.load(lead.id, tech)).rejects.toMatchObject({ statusCode: 404 });

    const view = await team.add(owner, lead.id, { userId: 'tech1', part: 'OTHER' });
    expect(view.team).toEqual([{ id: 'tech1', name: 'Tara', role: 'TECHNICIAN', part: 'OTHER' }]);
    expect(w.events.team.map((e) => e.userId)).toEqual(['tech1']);
    await expect(w.access.load(lead.id, tech)).resolves.toBeDefined();
    expect((await list.execute(tech, page)).items.map((v) => v.lead.id)).toEqual([lead.id]);
    expect((await list.execute(designer, page)).items).toEqual([]);
  });

  it('only the owner, an Admin or the person’s own department lead may add them', async () => {
    const { w, team } = setup();
    const lead = await addLead(w, { status: 'MEASUREMENT_SCHEDULED' });
    await expect(
      team.add(designer, lead.id, { userId: 'meas1', part: 'MEASUREMENT' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(team.add(measureLead, lead.id, { userId: 'meas1', part: 'MEASUREMENT' }))
      .rejects.toMatchObject({ statusCode: 404 });
    await team.add(admin, lead.id, { userId: 'meas1', part: 'MEASUREMENT' });
    await expect(
      team.add(otherSales, lead.id, { userId: 'designer1', part: 'DESIGN' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    // The wrong department for the part is refused.
    await expect(
      team.add(admin, lead.id, { userId: 'est1', part: 'DESIGN' }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('estimators go on the estimator list; removing takes them off', async () => {
    const { w, team } = setup();
    const lead = await addLead(w);
    const v = await team.add(admin, lead.id, { userId: 'est1', part: 'ESTIMATE' });
    expect(v.estimators.map((e) => e.id)).toEqual(['est1']);
    expect(w.events.estimators).toHaveLength(1);
    const after = await team.remove(admin, lead.id, 'est1');
    expect(after.estimators).toEqual([]);
    expect(after.lead.estimatorLeadId).toBeNull();
  });

  it('adding a designer moves the lead forward to design in progress, never back', async () => {
    const { w, team } = setup();
    const lead = await addLead(w, { status: 'MEASUREMENT_DONE' });
    await team.add(admin, lead.id, { userId: 'designer1', part: 'DESIGN' });
    expect(statusOf(w)).toBe('DESIGN_IN_PROGRESS');
    const auto = w.activities.rows.find((a) => a.type === 'STATUS_CHANGED');
    expect(auto?.data).toMatchObject({ automatic: true, to: 'DESIGN_IN_PROGRESS' });

    w.leads.rows[0]!.status = 'DESIGN_ESTIMATE_DONE';
    await team.remove(admin, lead.id, 'designer1');
    await team.add(admin, lead.id, { userId: 'designer1', part: 'DESIGN' });
    expect(statusOf(w)).toBe('DESIGN_ESTIMATE_DONE');
  });
});

describe('status changes ask for dates', () => {
  it('follow-up needs a date; the two "scheduled" statuses need one too', () => {
    expect(changeLeadStatusBodySchema.safeParse({ status: 'FOLLOW_UP' }).success).toBe(false);
    expect(
      changeLeadStatusBodySchema.safeParse({ status: 'FOLLOW_UP', followUpAt: '2026-12-09' })
        .success,
    ).toBe(true);
    expect(changeLeadStatusBodySchema.safeParse({ status: 'MEASUREMENT_SCHEDULED' }).success).toBe(
      false,
    );
    expect(
      changeLeadStatusBodySchema.safeParse({ status: 'DESIGN_ESTIMATE_SCHEDULED' }).success,
    ).toBe(false);
  });

  it('stores the dates and puts the measurer on the team', async () => {
    const { w, change } = setup();
    const lead = await addLead(w);
    const at = new Date('2026-12-10T05:30:00Z');
    await change.execute(owner, lead.id, {
      status: 'FOLLOW_UP',
      followUpAt: at,
      nextAction: 'Call back',
    });
    expect(w.leads.rows[0]).toMatchObject({ nextFollowUpAt: at, nextAction: 'Call back' });

    const v = await change.execute(owner, lead.id, {
      status: 'MEASUREMENT_SCHEDULED',
      scheduledAt: at,
      measurerId: 'meas1',
    });
    expect(v.lead.measurementAt).toEqual(at);
    expect(v.team.map((m) => [m.id, m.part])).toEqual([['meas1', 'MEASUREMENT']]);
    await expect(w.access.load(lead.id, measurer)).resolves.toBeDefined();
  });
});

describe('automatic status from work', () => {
  it('a measurement visit moves the lead to measurement done (forward only)', async () => {
    const { w, visit } = setup();
    const lead = await addLead(w, { status: 'MEASUREMENT_SCHEDULED' });
    await visit.execute(owner, lead.id, { purpose: 'SITE' });
    expect(statusOf(w)).toBe('MEASUREMENT_SCHEDULED');
    await visit.execute(owner, lead.id, {
      purpose: 'MEASUREMENT',
      latitude: 26.7,
      longitude: 88.4,
      accuracyM: 12,
    });
    expect(statusOf(w)).toBe('MEASUREMENT_DONE');
    expect(w.visits.rows[1]).toMatchObject({ purpose: 'MEASUREMENT', accuracyM: 12 });
  });

  it('design drafts by anyone on the team, final only by the lead; newest first', async () => {
    const { w, add, listWork } = setup();
    const member = {
      userId: 'designer1',
      part: 'DESIGN' as const,
      addedById: 'admin1',
      addedAt: new Date(),
    };
    const lead = await addLead(w, { status: 'MEASUREMENT_DONE', members: [member] });
    await add.execute(designer, lead.id, { note: 'Draft 1', final: false });
    expect(statusOf(w)).toBe('DESIGN_IN_PROGRESS');
    await expect(
      add.execute(designer, lead.id, { note: 'Done', final: true }),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    await add.execute(designLead, lead.id, { note: 'Final', final: true });
    expect(statusOf(w)).toBe('DESIGN_DONE');
    expect((await listWork.execute(designer, lead.id)).map((d) => d.design.note)).toEqual([
      'Final',
      'Draft 1',
    ]);
  });

  it('a final estimate moves the lead to estimate done; other teams cannot add one', async () => {
    const { w, add } = setup();
    const lead = await addLead(w, {
      status: 'DESIGN_DONE',
      estimatorIds: ['est9'],
      estimatorLeadId: 'est9',
    });
    await expect(add.execute(designLead, lead.id, { note: 'x' }, 'ESTIMATE')).rejects.toMatchObject({
      statusCode: 403,
    });
    await add.execute(
      { id: 'est9', role: 'ESTIMATION', isLead: true },
      lead.id,
      { note: 'BOQ', final: true },
      'ESTIMATE',
    );
    expect(statusOf(w)).toBe('DESIGN_ESTIMATE_DONE');
  });

  it('the lead sales person adds and finalises any kind; another sales person on the team only adds', async () => {
    const { w, add } = setup();
    const helper = {
      userId: 'sales2',
      part: 'OTHER' as const,
      addedById: 'admin1',
      addedAt: new Date(),
    };
    const lead = await addLead(w, {
      status: 'MEASUREMENT_SCHEDULED',
      assignedToId: 'sales1',
      members: [helper],
    });
    await add.execute(otherSales, lead.id, { note: 'Sizes from the client' }, 'MEASUREMENT');
    await expect(
      add.execute(otherSales, lead.id, { note: 'Done', final: true }, 'MEASUREMENT'),
    ).rejects.toMatchObject({ statusCode: 403 });
    await add.execute(owner, lead.id, { note: 'Done', final: true }, 'MEASUREMENT');
    expect(statusOf(w)).toBe('MEASUREMENT_DONE');
  });

  it('never touches a lost lead', async () => {
    const { w, visit } = setup();
    const lead = await addLead(w, { status: 'LOST' });
    await visit.execute(admin, lead.id, { purpose: 'MEASUREMENT' });
    expect(statusOf(w)).toBe('LOST');
  });
});

describe('manual call logging', () => {
  it('is refused while the feature is "coming soon"', async () => {
    const w = world();
    const lead = await addLead(w);
    const rec = new RecordCallUseCase(
      w.access,
      w.calls,
      w.leads,
      w.activities,
      w.directory,
      undefined,
      () => false,
    );
    await expect(
      rec.execute(owner, lead.id, { startedAt: new Date(), durationSec: 30, answered: true }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(w.calls.rows).toEqual([]);
  });
});

it.each(['DESIGN', 'ESTIMATE', 'MEASUREMENT'] as const)('edits %s in place without changing approval or stage', async (kind) => {
  const { w, add, listWork, deletion } = setup();
  const lead = await addLead(w);
  const folder = workFolder('root', lead.id, kind);
  const { design } = await add.execute(admin, lead.id, {
    note: 'Original', final: false, media: [{ kind: 'IMAGE', publicId: folder + '/first' }],
  }, kind);
  const stage = statusOf(w);
  const edit = { editEntry: { id: design.id, previousNote: 'Original' }, note: 'Updated' };
  await expect(add.execute(admin, lead.id, { ...edit, final: true }, kind)).rejects.toMatchObject({ statusCode: 400 });
  await expect(add.execute(admin, lead.id, edit, kind === 'DESIGN' ? 'ESTIMATE' : 'DESIGN')).rejects.toMatchObject({ statusCode: 404 });
  await add.execute(owner, lead.id, { ...edit, media: [{ kind: 'IMAGE', publicId: folder + '/second' }] }, kind);
  const rows = await listWork.execute(admin, lead.id, kind);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.design).toMatchObject({ id: design.id, note: 'Updated', final: false, userId: admin.id });
  expect(rows[0]?.design.media.map(m => m.publicId)).toEqual([folder + '/first', folder + '/second']);
  expect(statusOf(w)).toBe(stage);
  await expect(add.execute(admin, lead.id, edit, kind)).rejects.toMatchObject({ statusCode: 409 });
  await deletion.execute(admin, lead.id, design.id, true, kind);
  const revision = { ...edit, editEntry: { id: design.id, previousNote: 'Updated' } };
  await expect(add.execute(admin, lead.id, revision, kind)).rejects.toMatchObject({ statusCode: 404 });
  await deletion.execute(admin, lead.id, design.id, false, kind);
  w.leads.rows[0]!.status = 'WON';
  await expect(add.execute(admin, lead.id, revision, kind)).rejects.toMatchObject({ statusCode: 409 });
});

it('allows staff on the lead to add and revise measurements without changing approval or other work', async () => {
  const { w, add, listWork } = setup();
  const lead = await addLead(w, { members: [{ userId: tech.id, part: 'OTHER', addedById: admin.id, addedAt: new Date() }] });
  const { design } = await add.execute(tech, lead.id, { note: '120 cm' }, 'MEASUREMENT');
  const edit = { editMeasurement: { id: design.id, previousNote: '120 cm' }, note: '125 cm' };
  await add.execute(tech, lead.id, edit, 'MEASUREMENT');
  const rows = await listWork.execute(tech, lead.id, 'MEASUREMENT');
  expect(rows.map((row) => row.design.note)).toEqual(['125 cm']);
  await expect(add.execute(tech, lead.id, edit, 'MEASUREMENT')).rejects.toMatchObject({ statusCode: 409 });
  await expect(add.execute(tech, lead.id, { note: 'done', final: true }, 'MEASUREMENT')).rejects.toMatchObject({ statusCode: 403 });
  await expect(add.execute(tech, lead.id, { note: 'design' }, 'DESIGN')).rejects.toMatchObject({ statusCode: 403 });
  await expect(add.execute(otherSales, lead.id, edit, 'MEASUREMENT')).rejects.toMatchObject({ statusCode: 404 });
});

it('limits assigned Measurement staff to measurement work even when the lead has other entries', async () => {
  const { w, add, listWork, list, team } = setup();
  const lead = await addLead(w);
  await team.add(admin, lead.id, { userId: measurer.id, part: 'MEASUREMENT' });
  await add.execute(admin, lead.id, { note: 'estimate data' }, 'ESTIMATE');
  await add.execute(measurer, lead.id, { note: 'Width 90 cm' }, 'MEASUREMENT');
  expect((await list.execute(measurer, page)).items.map((item) => item.lead.id)).toEqual([lead.id]);
  expect(await listWork.execute(measurer, lead.id, 'MEASUREMENT')).toHaveLength(1);
  for (const kind of ['DESIGN', 'ESTIMATE'] as const) {
    await expect(listWork.execute(measurer, lead.id, kind)).rejects.toMatchObject({ statusCode: 403 });
    await expect(add.execute(measurer, lead.id, { note: 'x' }, kind)).rejects.toMatchObject({ statusCode: 403 });
  }
  expect(await listWork.execute(admin, lead.id, 'ESTIMATE')).toHaveLength(1);
});

it('retains measurement attachments and protects finalized entries', async () => {
  const { w, add, team } = setup();
  const lead = await addLead(w);
  await team.add(admin, lead.id, { userId: measurer.id, part: 'MEASUREMENT' });
  const file = (id: string) => ({ kind: 'IMAGE' as const, publicId: 'root/leads/' + lead.id + '/measurement/' + id });
  const { design } = await add.execute(admin, lead.id, { media: [file('first')] }, 'MEASUREMENT');
  const edited = await add.execute(measurer, lead.id, {
    editMeasurement: { id: design.id, previousNote: null },
    note: 'Height 75 cm', media: [file('second')],
  }, 'MEASUREMENT');
  expect(edited.design.media.map((item) => item.publicId)).toEqual([file('first').publicId, file('second').publicId]);
  const approved = await add.execute(admin, lead.id, { note: 'Approved', final: true }, 'MEASUREMENT');
  await expect(add.execute(measurer, lead.id, {
    editMeasurement: { id: approved.design.id, previousNote: 'Approved' }, note: 'New',
  }, 'MEASUREMENT')).rejects.toMatchObject({ statusCode: 403 });
});

describe('measurement deletion', () => {
  it('lets the creator remove a draft and only an admin inspect and restore it with its files', async () => {
    const { w, team, add, deletion, listWork, work } = setup();
    const lead = await addLead(w);
    await team.add(admin, lead.id, { userId: measurer.id, part: 'MEASUREMENT' });
    const publicId = 'root/leads/' + lead.id + '/measurement/photo';
    const { design } = await add.execute(measurer, lead.id, {
      note: 'Draft', media: [{ kind: 'IMAGE', publicId }],
    }, 'MEASUREMENT');
    await expect(deletion.execute(owner, lead.id, design.id, true)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deletion.execute(otherSales, lead.id, design.id, true)).rejects.toMatchObject({ statusCode: 404 });
    await deletion.execute(measurer, lead.id, design.id, true);
    expect(await listWork.execute(admin, lead.id, 'MEASUREMENT')).toEqual([]);
    await expect(listWork.execute(measurer, lead.id, 'MEASUREMENT', true)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deletion.execute(measurer, lead.id, design.id, false)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deletion.execute(admin, lead.id, design.id, true)).rejects.toMatchObject({ statusCode: 404 });
    await expect(add.execute(admin, lead.id, {
      editMeasurement: { id: design.id, previousNote: 'Draft' }, note: 'Changed',
    }, 'MEASUREMENT')).rejects.toMatchObject({ statusCode: 404 });
    const [removed] = await listWork.execute(admin, lead.id, 'MEASUREMENT', true);
    expect(removed?.design.deletedById).toBe(measurer.id);
    expect(removed?.design.deletedAt).toBeInstanceOf(Date);
    await deletion.execute(admin, lead.id, design.id, false);
    expect(await listWork.execute(admin, lead.id, 'MEASUREMENT', true)).toEqual([]);
    const [restored] = await listWork.execute(measurer, lead.id, 'MEASUREMENT');
    expect(restored?.design).toMatchObject({ note: 'Draft', userId: measurer.id, media: [{ publicId }] });
    expect(work.history.map(h => [h.byId, h.deleted])).toEqual([[measurer.id, true], [admin.id, false]]);
  });

  it('protects finals and unrelated work and preserves the lead stage', async () => {
    const { w, add, deletion, team } = setup();
    const lead = await addLead(w);
    await team.add(admin, lead.id, { userId: measurer.id, part: 'MEASUREMENT' });
    const draft = await add.execute(owner, lead.id, { note: 'Draft' }, 'MEASUREMENT');
    await deletion.execute(admin, lead.id, draft.design.id, true);
    const final = await add.execute(owner, lead.id, { note: 'Final', final: true }, 'MEASUREMENT');
    await expect(deletion.execute(owner, lead.id, final.design.id, true)).rejects.toMatchObject({ statusCode: 403 });
    await deletion.execute(admin, lead.id, final.design.id, true);
    expect(statusOf(w)).toBe('MEASUREMENT_DONE');
    await deletion.execute(admin, lead.id, final.design.id, false);
    const other = await addLead(w, { phone: '9876500002' });
    await expect(deletion.execute(admin, other.id, final.design.id, true)).rejects.toMatchObject({ statusCode: 404 });
    const design = await add.execute(admin, lead.id, { note: 'Design', final: false }, 'DESIGN');
    await expect(deletion.execute(admin, lead.id, design.design.id, true)).rejects.toMatchObject({ statusCode: 404 });
    await expect(deletion.execute(measurer, lead.id, design.design.id, true, 'DESIGN')).rejects.toMatchObject({ statusCode: 403 });
    await deletion.execute(admin, lead.id, design.design.id, true, 'DESIGN');
    await deletion.execute(admin, lead.id, design.design.id, false, 'DESIGN');
    const estimate = await add.execute(admin, lead.id, { note: 'Estimate', final: false }, 'ESTIMATE');
    await deletion.execute(admin, lead.id, estimate.design.id, true, 'ESTIMATE');
    await deletion.execute(admin, lead.id, estimate.design.id, false, 'ESTIMATE');
    w.leads.rows[0]!.status = 'WON';
    await expect(deletion.execute(admin, lead.id, draft.design.id, false)).rejects.toMatchObject({ statusCode: 409 });
    await expect(deletion.execute(admin, lead.id, final.design.id, true)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('limited lead access', () => {
  for (const [actor, own, other] of [
    [measurer, 'MEASUREMENT', 'DESIGN'],
    [designer, 'DESIGN', 'MEASUREMENT'],
  ] as const) {
    it(actor.role + ' can submit only its own work and update an accessible site', async () => {
      const { w, team, listWork, add, list } = setup();
      const lead = await addLead(w);
      const location = new UpdateLeadCoordinatesUseCase(w.access, w.leads);
      const point = { latitude: 26.71, longitude: 88.43 };
      await expect(location.execute(actor, lead.id, point)).rejects.toMatchObject({ statusCode: 404 });
      await team.add(admin, lead.id, { userId: actor.id, part: own });
      const base = { page: 1, pageSize: 1 };
      const all = await list.execute(actor, { ...base, excludeLost: true });
      const won = await list.execute(actor, { ...base, status: ['WON'] });
      const invalid = await list.execute(actor, { ...base, status: ['INVALID_DATA'] });
      expect(all.items[0]?.lead.id).toBe(lead.id);
      expect(all.total - won.total - invalid.total).toBe(1);
      const before = statusOf(w);
      await location.execute(actor, lead.id, point);
      expect(await w.access.load(lead.id, actor)).toMatchObject({ coordinates: point, status: before });
      await add.execute(actor, lead.id, { note: 'Draft', final: false }, own);
      expect(await listWork.execute(actor, lead.id, own)).toHaveLength(1);
      for (const kind of [other, 'ESTIMATE'] as const) {
        await expect(listWork.execute(actor, lead.id, kind)).rejects.toMatchObject({ statusCode: 403 });
        await expect(add.execute(actor, lead.id, { note: 'Draft', final: false }, kind))
          .rejects.toMatchObject({ statusCode: 403 });
      }
      await w.leads.update(lead.id, { status: 'WON' });
      await expect(location.execute(actor, lead.id, point)).rejects.toMatchObject({ statusCode: 409 });
    });
  }

  it('rejects invalid coordinates and unrelated edits', () => {
    expect(leadCoordinatesSchema.safeParse({ latitude: 91, longitude: 88 }).success).toBe(false);
    expect(leadCoordinatesSchema.safeParse({ latitude: 26, longitude: 88, status: 'WON' }).success).toBe(false);
  });
});
