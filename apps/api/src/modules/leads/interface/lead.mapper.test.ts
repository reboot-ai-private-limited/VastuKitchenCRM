import { expect, it } from 'vitest';
import { measurementLeadSchema } from '@vastu/contracts';
import { world, addLead } from '../application/testing/fakes.js';
import { toLeadDto, toMeasurementLead } from './lead.mapper.js';

it('returns only contact and measurement fields even for leads already at the estimate stage', async () => {
  const w = world();
  const lead = await addLead(w, {
    notes: 'Private pricing', address: 'Main Road', status: 'DESIGN_ESTIMATE_DONE',
    email: 'private@example.org', estimatorIds: ['est1'],
  });
  const [view] = await w.views.build([lead]);
  const result = toMeasurementLead(view!);
  expect(measurementLeadSchema.strict().parse(result)).toEqual(result);
  expect(result).toMatchObject({ address: 'Main Road', name: lead.name, phone: lead.phone });
  expect(result).not.toHaveProperty('status');
  expect(toLeadDto(view!)).toMatchObject({ notes: 'Private pricing', status: 'DESIGN_ESTIMATE_DONE' });
});
