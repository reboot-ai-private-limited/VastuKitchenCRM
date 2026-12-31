import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeLeadStatusBodySchema } from '@vastu/contracts';
import { bookingFields } from './booking';

const blank = { siteAddress: '', requirements: '', commitments: '', deliveryDate: '' };

test('empty booking fields leave the original Won payload unchanged', () => {
  assert.deepEqual(bookingFields({ ...blank, commitments: '  ' }), {});
});

test('project briefs survive validation and offline JSON storage independently', () => {
  const body = changeLeadStatusBodySchema.parse({
    status: 'WON',
    projects: [
      {
        projectTypeId: 'kitchen',
        name: 'Kitchen',
        ...bookingFields({
          siteAddress: ' Site A ',
          requirements: ' Oak ',
          commitments: ' Include handles ',
          deliveryDate: '2027-03-01',
        }),
      },
      { projectTypeId: 'storage', name: 'Storage', ...bookingFields(blank) },
    ],
  });
  const [first, second] = JSON.parse(JSON.stringify(body)).projects;
  assert.equal(first.siteAddress, 'Site A');
  assert.deepEqual(first.salesBrief, {
    requirements: 'Oak',
    commitments: 'Include handles',
    deliveryDate: '2027-03-01',
  });
  assert.equal(second.salesBrief, undefined);
});
