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
    const lead = await addLead(w, { status: 'MEASUREMENT_DONE' });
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
    const lead = await addLead(w, { status: 'DESIGN_IN_PROGRESS' });
    await change.execute(designer, lead.id, { status: 'MEASUREMENT_DONE' });
    // A re-measure hands the lead back to the field team: it leaves the design pipeline.
    await change.execute(designer, lead.id, { status: 'MEASUREMENT_SCHEDULED' });
    await expect(w.access.load(lead.id, designer)).rejects.toMatchObject({ statusCode: 404 });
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
