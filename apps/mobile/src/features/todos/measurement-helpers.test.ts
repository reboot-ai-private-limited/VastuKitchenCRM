import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TodoDto } from '@vastu/contracts';
import { measurementAccess, runLimited } from './measurement-helpers';

const todo = (over: Partial<TodoDto> = {}, system: Partial<NonNullable<TodoDto['system']>> = {}) =>
  ({
    completed: null,
    measurements: [],
    system: { locked: false, skippedReason: null, canAddMeasurement: true, canMarkFinal: true, ...system },
    ...over,
  }) as unknown as TodoDto;

describe('measurementAccess', () => {
  it('open to-do: may add and mark Final', () => {
    const a = measurementAccess(todo());
    assert.equal(a.canAdd, true);
    assert.equal(a.canFinal, true);
  });
  it('done to-do: Final is locked until it is reopened', () => {
    const a = measurementAccess(todo({ completed: { at: 'x', by: { id: '1', name: 'A' } } as never }));
    assert.equal(a.canFinal, false);
    assert.equal(a.canAdd, false);
    assert.match(a.hint, /Reopen/);
  });
  it('a locked to-do offers nothing', () => {
    const a = measurementAccess(todo({}, { locked: true }));
    assert.equal(a.canAdd, false);
    assert.equal(a.canFinal, false);
  });
  it('no permission: nothing', () => {
    const a = measurementAccess(todo({}, { canAddMeasurement: false, canMarkFinal: false }));
    assert.equal(a.canAdd, false);
    assert.equal(a.canFinal, false);
  });
});

describe('runLimited', () => {
  it('never runs more than the limit at once, keeps order, and a failure does not stop the rest', async () => {
    let running = 0;
    let peak = 0;
    const seen: number[] = [];
    const res = await runLimited(
      [1, 2, 3, 4, 5, 6, 7],
      3,
      async (n) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        if (n === 4) throw new Error('bad');
        return n * 2;
      },
      (done) => seen.push(done),
    );
    assert.equal(peak, 3);
    assert.deepEqual(res.map((r) => r.ok), [true, true, true, false, true, true, true]);
    assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(res[2]!.ok && res[2]!.value, 6);
  });
});
