import { describe, expect, it } from 'vitest';
import { ChangeLeadStatusUseCase } from './changeLeadStatus.usecase.js';
import { addLead, world } from '../testing/fakes.js';

const designer = { id: 'designer1', role: 'DESIGNER' as const };
const designLead = { id: 'designer2', role: 'DESIGNER' as const, isLead: true };
const estimator = { id: 'est1', role: 'ESTIMATION' as const };

function setup() {
  const w = world();
  const change = new ChangeLeadStatusUseCase(
    w.access,
    w.leads,
    w.activities,
    w.directory,
    w.events,
    w.views,
  );
  return { w, change };
}

describe('design, then estimate (forwards and back)', () => {
  it('a designer works the design; only the design team lead marks it done', async () => {
    const { w, change } = setup();
    const lead = await addLead(w, {
      status: 'MEASUREMENT_DONE',
      members: [{ userId: 'designer1', part: 'DESIGN', addedById: 'admin1', addedAt: new Date() }],
    });
    await change.execute(designer, lead.id, { status: 'DESIGN_IN_PROGRESS' });
    await expect(
      change.execute(designer, lead.id, { status: 'DESIGN_DONE' }),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    await change.execute(designLead, lead.id, { status: 'DESIGN_DONE' });
    expect(w.leads.rows[0]?.status).toBe('DESIGN_DONE');
  });

  it('steps can be redone: back to measurement (field team), then design again', async () => {
    const { w, change } = setup();
    const lead = await addLead(w, {
      status: 'DESIGN_IN_PROGRESS',
      members: [{ userId: 'designer1', part: 'DESIGN', addedById: 'admin1', addedAt: new Date() }],
    });
    await change.execute(designer, lead.id, { status: 'MEASUREMENT_DONE' });
    // A re-measure hands the lead back to the field team. The designer on it still sees it; the
    // design lead (who sees the design stages) and other designers do not.
    await change.execute(designer, lead.id, {
      status: 'MEASUREMENT_SCHEDULED',
      scheduledAt: new Date(),
    });
    await expect(w.access.load(lead.id, designer)).resolves.toBeDefined();
    await expect(w.access.load(lead.id, designLead)).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      w.access.load(lead.id, { id: 'designer3', role: 'DESIGNER' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await change.execute({ id: 'admin1', role: 'ADMIN' }, lead.id, { status: 'MEASUREMENT_DONE' });
    await change.execute(designer, lead.id, { status: 'DESIGN_IN_PROGRESS' });
    expect(w.leads.rows[0]?.status).toBe('DESIGN_IN_PROGRESS');
    await expect(change.execute(designer, lead.id, { status: 'WON' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('estimators move the estimate, and can send it back to design done', async () => {
    const { w, change } = setup();
    const lead = await addLead(w, {
      status: 'DESIGN_DONE',
      estimatorIds: ['est1'],
      estimatorLeadId: 'est1',
    });
    await change.execute(estimator, lead.id, { status: 'DESIGN_ESTIMATE_SCHEDULED' });
    await change.execute(estimator, lead.id, { status: 'DESIGN_ESTIMATE_DONE' });
    await change.execute(estimator, lead.id, { status: 'DESIGN_DONE' });
    expect(w.leads.rows[0]?.status).toBe('DESIGN_DONE');
    await expect(
      change.execute(estimator, lead.id, { status: 'DESIGN_IN_PROGRESS' }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
