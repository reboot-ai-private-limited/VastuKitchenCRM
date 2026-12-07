import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { monthGrid, monthTitle, shiftMonth } from './month';

describe('month grid', () => {
  it('starts weeks on Monday and covers a leap February', () => {
    const weeks = monthGrid('2028-02');
    assert.equal(weeks[0]![0], null); // 1 Feb 2028 is a Tuesday
    assert.equal(weeks[0]![1], '2028-02-01');
    assert.equal(weeks.flat().filter(Boolean).length, 29);
    assert.ok(weeks.every((w) => w.length === 7));
  });

  it('moves across years', () => {
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
    assert.equal(shiftMonth('2027-01', -1), '2026-12');
    assert.equal(monthTitle('2026-12'), 'December 2026');
  });
});
