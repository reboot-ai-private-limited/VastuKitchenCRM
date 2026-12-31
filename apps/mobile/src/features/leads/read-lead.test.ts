import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLead, readLeadPages } from './read-lead';

const contact = { id: '1', name: 'Kitchen', phone: '9876543210', altPhone: null, city: null };
const full = {
  ...contact, email: null, notes: null, source: 'OTHER', status: 'NEW', statusChangedAt: '2026-12-20',
  createdAt: '2026-12-20', isStuck: false, assignedTo: null, lostReason: null, customerId: null,
};

test('limited contacts do not need a sales stage or product list', () => {
  const lead = readLead(contact);
  assert.deepEqual(lead.otherPhones, []);
  assert.ok(!('productsOfInterest' in lead));
  assert.equal(readLead({ ...contact, status: 'WON' }).status, 'WON');
});

test('older sales rows get array defaults and unknown stages fall back to contacts', () => {
  const lead = readLead(full);
  assert.ok('productsOfInterest' in lead);
  assert.deepEqual(lead.productsOfInterest, []);
  assert.deepEqual(lead.team, []);
  assert.deepEqual(lead.estimators, []);
  const changed = readLead({ ...full, status: 'FUTURE_STAGE' });
  assert.ok(!('productsOfInterest' in changed));
  assert.ok(!('notes' in changed));
});

test('corrupt persisted pages and duplicate entries do not take down good rows', () => {
  const result = readLeadPages([null, {}, { items: [null, contact, 4, full, { ...full, id: '2' }] }]);
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.items.map((lead) => lead.id), ['1', '2']);
  assert.throws(() => readLead(null), /reload/);
});
