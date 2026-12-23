import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ProjectActivityDto, TodoCommentDto } from '@vastu/contracts';
import { activityDetail, describeTodoLine, historyDayLabel, mergeTodoStream } from './todo-history';

const line = (over: Partial<ProjectActivityDto> = {}): ProjectActivityDto => ({
  id: 'a1',
  type: 'TODO_COMPLETED',
  at: '2026-12-07T06:00:00.000Z',
  actor: { id: 'u1', name: 'Asha' },
  data: { todoId: 't1', todoTitle: 'Site measurement' },
  ...over,
});

const comment = (id: string, createdAt: string): TodoCommentDto =>
  ({
    id,
    createdAt,
    text: 'hi',
    images: [],
    author: { id: 'u2', name: 'Dev' },
    canDelete: false,
  }) as unknown as TodoCommentDto;

// 7 Dec 2026, 4 pm IST.
const NOW = new Date('2026-12-07T10:30:00.000Z');

describe('historyDayLabel', () => {
  it('says Today, Yesterday, else "5 Dec", in IST', () => {
    assert.equal(historyDayLabel('2026-12-07T01:00:00.000Z', NOW), 'Today');
    // 11:30 pm on the 6th in IST is still yesterday, though it is the 6th in UTC too.
    assert.equal(historyDayLabel('2026-12-06T18:00:00.000Z', NOW), 'Yesterday');
    // 1 am IST on the 7th is the 6th in UTC: still Today.
    assert.equal(historyDayLabel('2026-12-06T19:45:00.000Z', NOW), 'Today');
    assert.equal(historyDayLabel('2026-12-05T06:00:00.000Z', NOW), '5 Dec');
  });
});

describe('activityDetail / describeTodoLine', () => {
  it('words assignments, dates, files and reasons', () => {
    assert.equal(
      activityDetail(line({ type: 'TODO_ASSIGNED', data: { addedNames: ['Rakesh', 'Tanu'], removedNames: ['Dev'] } })),
      'added Rakesh and Tanu; removed Dev',
    );
    assert.deepEqual(
      describeTodoLine(
        line({ type: 'TODO_DUE_CHANGED', data: { from: '2026-12-14', to: '2026-12-18', reason: 'material late' } }),
      ),
      { who: 'Asha', what: 'changed the due date: 14 Dec → 18 Dec (material late)' },
    );
    assert.equal(
      describeTodoLine(line({ type: 'TODO_DUE_CHANGED', data: { from: '2026-12-14', to: null } })).what,
      'changed the due date: removed the date (was 14 Dec)',
    );
    assert.equal(describeTodoLine(line({ type: 'TODO_FILES_ADDED', data: { count: 3 } })).what, 'added 3 files');
    assert.equal(
      describeTodoLine(line({ type: 'TODO_CREATED', data: { assigneeNames: ['Rakesh'], dueOn: '2026-12-14' } })).what,
      'added this to-do: for Rakesh, due 14 Dec',
    );
  });

  it('names the automatic ticks', () => {
    assert.deepEqual(describeTodoLine(line({ actor: null, data: { auto: 'DESIGN' } })), {
      who: 'Design approval',
      what: 'ticked it',
    });
    assert.deepEqual(describeTodoLine(line({ type: 'TODO_REOPENED', actor: null, data: { auto: 'PAYMENT' } })), {
      who: 'Payments',
      what: 'reopened it: a receipt was removed',
    });
    assert.equal(describeTodoLine(line({ type: 'TODO_OPENED', actor: null })).who, 'It');
  });
});

describe('mergeTodoStream', () => {
  it('puts comments and history in time order with one marker per day', () => {
    const out = mergeTodoStream(
      [comment('c1', '2026-12-07T08:00:00.000Z'), comment('c2', '2026-12-05T06:00:00.000Z')],
      [line({ id: 'h1', at: '2026-12-07T06:00:00.000Z' }), line({ id: 'h2', at: '2026-12-05T07:00:00.000Z' })],
      NOW,
    );
    assert.deepEqual(
      out.map((i) => (i.kind === 'day' ? i.label : i.key)),
      ['5 Dec', 'c:c2', 'a:h2', 'Today', 'a:h1', 'c:c1'],
    );
  });

  it('is empty with nothing', () => {
    assert.deepEqual(mergeTodoStream([], [], NOW), []);
  });
});

it('an early delivery reads as one, with its number and reason', () => {
  const line = describeTodoLine({
    type: 'EARLY_DELIVERY',
    actor: { id: 'u', name: 'Asha' },
    data: { number: 'DLV/2026/0001', reason: 'Site asked' },
  } as unknown as Parameters<typeof describeTodoLine>[0]);
  assert.deepEqual(line, { who: 'Asha', what: 'delivered before Dispatch: DLV/2026/0001 (Site asked)' });
});
