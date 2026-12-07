import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TodoDto } from '@vastu/contracts';
import {
  cardAction,
  groupTodos,
  needsDueReason,
  parseRupees,
  productionCount,
} from './todo-helpers';

type System = NonNullable<TodoDto['system']>;

const system = (over: Partial<System> = {}): System => ({
  team: 'FACTORY',
  highImpact: false,
  needsFile: false,
  paymentPercent: null,
  clearedReason: null,
  locked: false,
  waitingFor: [],
  skippedReason: null,
  overrideReason: null,
  checkAgain: false,
  dateAtRisk: false,
  canOverride: false,
  ...over,
});

const todo = (over: Partial<TodoDto> = {}) =>
  ({
    id: 'a',
    system: null,
    siteRequirement: false,
    completed: null,
    files: [],
    dueOn: null,
    ...over,
  }) as TodoDto;

describe('cardAction', () => {
  it('ticks an ordinary to-do and reopens a done one', () => {
    assert.equal(cardAction(todo(), false), 'done');
    assert.equal(cardAction(todo(), true), 'reopen');
  });

  it('has no tick while waiting', () => {
    assert.equal(cardAction(todo({ system: system({ locked: true }) }), false), 'waiting');
  });

  it('asks for money or a file instead of a tick', () => {
    assert.equal(cardAction(todo({ system: system({ paymentPercent: 50 }) }), false), 'payment');
    const needsFile = system({ needsFile: true });
    assert.equal(cardAction(todo({ system: needsFile }), false), 'upload');
    const filed = todo({ system: needsFile, files: [{} as TodoDto['files'][number]] });
    assert.equal(cardAction(filed, false), 'done');
  });
});

describe('groupTodos', () => {
  const list = [
    todo({ id: 'ready' }),
    todo({ id: 'waiting', system: system({ locked: true }) }),
    todo({ id: 'done', completed: {} as TodoDto['completed'], system: system() }),
    todo({ id: 'extra', siteRequirement: true }),
  ];
  const ids = (t: TodoDto[]) => t.map((x) => x.id);

  it('splits into ready, waiting and done, with extras apart', () => {
    const g = groupTodos(list, 'all');
    assert.deepEqual(ids(g.ready), ['ready']);
    assert.deepEqual(ids(g.waiting), ['waiting']);
    assert.deepEqual(ids(g.done), ['done']);
    assert.deepEqual(ids(g.extras), ['extra']);
  });

  it('filters production and other', () => {
    const production = groupTodos(list, 'production');
    assert.deepEqual(ids(production.ready), []);
    assert.deepEqual(ids(production.extras), []);
    assert.deepEqual(ids(groupTodos(list, 'other').waiting), []);
    assert.deepEqual(productionCount(list), { done: 1, total: 2 });
  });
});

describe('needsDueReason', () => {
  it('is only for moving a date a master-list to-do already has', () => {
    const dated = todo({ system: system(), dueOn: '2026-12-10' });
    assert.equal(needsDueReason(dated, '2026-12-12'), true);
    assert.equal(needsDueReason(dated, ''), true);
    assert.equal(needsDueReason(dated, '2026-12-10'), false);
    assert.equal(needsDueReason(todo({ system: system() }), '2026-12-12'), false);
    assert.equal(needsDueReason(todo({ dueOn: '2026-12-10' }), '2026-12-12'), false);
  });
});

describe('parseRupees', () => {
  it('takes whole positive rupees with Indian commas', () => {
    assert.equal(parseRupees('2,50,000'), 250000);
    assert.equal(parseRupees(' 900 '), 900);
    for (const bad of ['', '0', '-5', '10.5', 'abc']) assert.equal(parseRupees(bad), null, bad);
  });
});

describe('pickerName', () => {
  it('marks you and people who join after payment', async () => {
    const { pickerName } = await import('./todo-helpers');
    assert.equal(pickerName({ id: 'u1', name: 'Asha' }, 'u1'), 'Asha (You)');
    assert.equal(
      pickerName({ id: 'u2', name: 'Rakesh Thapa', waiting: true }),
      'Rakesh Thapa · joins after payment',
    );
    assert.equal(pickerName({ id: 'u3', name: 'Dev', waiting: false }), 'Dev');
    assert.equal(pickerName({ id: 'u4', name: 'Mina', role: 'DISPATCH' }), 'Mina (Dispatch)');
  });
});
