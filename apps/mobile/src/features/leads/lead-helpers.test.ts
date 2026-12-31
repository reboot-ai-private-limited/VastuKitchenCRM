import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  callLogging,
  dateKind,
  initialForm,
  manageableParts,
  mayAddWork,
  mayChangeStatus,
  mayLogVisit,
  mayMarkFinal,
  mayRemoveMember,
  searchPeople,
  statusBody,
  statusesFor,
  type StatusForm,
} from './lead-helpers';

const TODAY = '2026-12-07';
const form = (over: Partial<StatusForm> = {}): StatusForm => ({
  note: '',
  date: '',
  time: '11:00',
  nextAction: '',
  measurerId: null,
  ...over,
});

test('only three statuses need a date', () => {
  assert.equal(dateKind('FOLLOW_UP'), 'followUp');
  assert.equal(dateKind('MEASUREMENT_SCHEDULED'), 'measurement');
  assert.equal(dateKind('DESIGN_ESTIMATE_SCHEDULED'), 'estimate');
  assert.equal(dateKind('CONTACTED'), null);
});

test('follow-up sends 9 am India time and what to do', () => {
  assert.deepEqual(
    statusBody('FOLLOW_UP', form({ date: '2026-12-10', nextAction: ' Send quote ' }), TODAY),
    {
      body: { status: 'FOLLOW_UP', followUpAt: '2026-12-10T03:30:00.000Z', nextAction: 'Send quote' },
    },
  );
});

test('measurement sends the chosen time and person', () => {
  const r = statusBody(
    'MEASUREMENT_SCHEDULED',
    form({ date: TODAY, time: '14:30', measurerId: 'u1', note: 'Call first' }),
    TODAY,
  );
  assert.deepEqual(r, {
    body: {
      status: 'MEASUREMENT_SCHEDULED',
      note: 'Call first',
      scheduledAt: '2026-12-07T09:00:00.000Z',
      measurerId: 'u1',
    },
  });
});

test('estimate sends a date, and no measurer', () => {
  assert.deepEqual(
    statusBody('DESIGN_ESTIMATE_SCHEDULED', form({ date: TODAY, measurerId: 'u1' }), TODAY),
    { body: { status: 'DESIGN_ESTIMATE_SCHEDULED', scheduledAt: '2026-12-07T03:30:00.000Z' } },
  );
});

test('refuses a missing, impossible or past date, and a bad time', () => {
  for (const date of ['', '12/10/2026', '2026-02-30', '2026-12-06']) {
    assert.ok('error' in statusBody('FOLLOW_UP', form({ date }), TODAY), date);
  }
  for (const time of ['', '25:00', '9am']) {
    assert.ok('error' in statusBody('MEASUREMENT_SCHEDULED', form({ date: TODAY, time }), TODAY), time);
  }
});

test('lost sends the text as the reason; others as a note', () => {
  assert.deepEqual(statusBody('LOST', form({ note: 'Budget' }), TODAY), {
    body: { status: 'LOST', lostReason: 'Budget' },
  });
  assert.deepEqual(statusBody('CONTACTED', form(), TODAY), { body: { status: 'CONTACTED' } });
});

test('searches people by name or role, keeping the chosen one in view', () => {
  const people = [
    { id: '1', name: 'Asha Roy', role: 'Measurement' },
    { id: '2', name: 'Bimal Das', role: 'Sales' },
  ];
  const ids = (search: string, chosen: string | null = null) =>
    searchPeople(people, search, chosen).map((p) => p.id);
  assert.deepEqual(ids(''), ['1', '2']);
  assert.deepEqual(ids('  ASH '), ['1']);
  assert.deepEqual(ids('sales'), ['2']);
  assert.deepEqual(ids('asha', '2'), ['1', '2']);
  assert.deepEqual(ids('zzz'), []);
});

test('each role is offered only the statuses it may set', () => {
  assert.deepEqual(statusesFor('MEASUREMENT'), ['MEASUREMENT_SCHEDULED', 'MEASUREMENT_DONE']);
  assert.deepEqual(statusesFor('ESTIMATION'), [
    'DESIGN_DONE',
    'DESIGN_ESTIMATE_SCHEDULED',
    'DESIGN_ESTIMATE_DONE',
  ]);
  assert.equal(statusesFor('DESIGNER')?.includes('WON'), false);
  assert.equal(statusesFor('SALES'), null);
  assert.equal(mayChangeStatus('OFFICE'), false);
  assert.equal(mayChangeStatus('TECHNICIAN'), false);
  assert.equal(mayChangeStatus('MEASUREMENT'), false);
});

test('the owner, Admin and Sales leader staff every part; a department lead only theirs', () => {
  const all = ['MEASUREMENT', 'DESIGN', 'ESTIMATE', 'OTHER'];
  assert.deepEqual(manageableParts('ADMIN', false, false), all);
  assert.deepEqual(manageableParts('SALES', false, true), all);
  assert.deepEqual(manageableParts('SALES', true, false), all);
  assert.deepEqual(manageableParts('DESIGNER', true, false), ['DESIGN']);
  assert.deepEqual(manageableParts('DESIGNER', false, false), []);
  assert.equal(mayRemoveMember('DESIGNER', true, false, 'DESIGNER'), true);
  assert.equal(mayRemoveMember('DESIGNER', true, false, 'ESTIMATION'), false);
  assert.equal(mayRemoveMember('SALES', false, false, 'DESIGNER'), false);
});

test('a department adds its own work; only its lead or Admin marks it final', () => {
  assert.equal(mayAddWork('DESIGNER', 'DESIGN'), true);
  assert.equal(mayAddWork('DESIGNER', 'MEASUREMENT'), false);
  assert.equal(mayAddWork('DESIGNER', 'ESTIMATE'), false);
  assert.equal(mayAddWork('ADMIN', 'MEASUREMENT'), true);
  assert.equal(mayAddWork('TECHNICIAN', 'MEASUREMENT'), true);
  assert.equal(mayAddWork('MEASUREMENT', 'ESTIMATE'), false);
  assert.equal(mayAddWork('MEASUREMENT', 'DESIGN'), false);
  assert.equal(mayMarkFinal('DESIGNER', false, 'DESIGN'), false);
  assert.equal(mayMarkFinal('DESIGNER', true, 'DESIGN'), true);
  assert.equal(mayAddWork('SALES', 'ESTIMATE'), true);
  assert.equal(mayMarkFinal('SALES', true, 'DESIGN'), true);
  assert.equal(mayMarkFinal('SALES', false, 'DESIGN', true), true);
  assert.equal(mayMarkFinal('SALES', false, 'DESIGN'), false);
});

test('visits follow the permission row, with default roles until it loads', () => {
  assert.equal(mayLogVisit('ADMIN', undefined), true);
  assert.equal(mayLogVisit('TECHNICIAN', undefined), true);
  assert.equal(mayLogVisit('OFFICE', undefined), false);
  assert.equal(mayLogVisit('CUSTOMER', undefined), false);
  const row = (level: 'NONE' | 'EDIT') =>
    ({ visits: { level, scope: 'OWN' } }) as unknown as Parameters<typeof mayLogVisit>[1];
  assert.equal(mayLogVisit('SALES', row('NONE')), false);
  assert.equal(mayLogVisit('OFFICE', row('EDIT')), true);
});

test('a missing feature key means call logging is on', () => {
  assert.equal(callLogging(undefined), 'on');
  assert.equal(callLogging({}), 'on');
  assert.equal(callLogging({ callLogging: 'coming_soon' }), 'coming_soon');
  assert.equal(callLogging({ callLogging: 'off' }), 'off');
});

const lead = {
  status: 'FOLLOW_UP' as const,
  nextFollowUpAt: '2026-12-01T04:30:00.000Z', // past, 10 am India
  measurementAt: null,
  estimateAt: null,
  lostReason: null,
  nextAction: 'Send quote',
};

test('picking the same status needs a new date or a note', () => {
  const start = initialForm(lead, 'FOLLOW_UP');
  assert.equal(start.date, '2026-12-01');
  assert.equal(start.nextAction, 'Send quote');
  assert.deepEqual(statusBody('FOLLOW_UP', start, TODAY, lead), {
    error: 'Choose a new date or add a note.',
  });
});

test('a new date moves a follow-up', () => {
  const r = statusBody('FOLLOW_UP', { ...initialForm(lead, 'FOLLOW_UP'), date: '2026-12-10' }, TODAY, lead);
  assert.equal('body' in r && r.body.followUpAt, '2026-12-10T03:30:00.000Z');
});

test('a note alone keeps the exact old date, past or not', () => {
  const r = statusBody('FOLLOW_UP', { ...initialForm(lead, 'FOLLOW_UP'), note: 'Rang' }, TODAY, lead);
  assert.equal('body' in r && r.body.followUpAt, lead.nextFollowUpAt);
});

test('another status starts empty, and the same one without a date needs a note', () => {
  assert.equal(initialForm(lead, 'CONTACTED').date, '');
  const contacted = { ...lead, status: 'CONTACTED' as const };
  assert.deepEqual(statusBody('CONTACTED', initialForm(contacted, 'CONTACTED'), TODAY, contacted), {
    error: 'Add a note first.',
  });
});
