import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blankDraft, boxOf, cutBody, cutState, sizesOf, type CutState } from './cut-helpers';

const d = (length: string, width = '') => ({ ...blankDraft('ft'), length, width });
const box = (length: number, width: number | null = null) => ({ length, width, height: null, unit: 'ft' as const });

describe('cut helpers', () => {
  it('reads sizes as typed', () => {
    assert.deepEqual(boxOf(d('2,5', '4')), box(2.5, 4));
    assert.equal(boxOf(d('', '4')), null);
    assert.equal(boxOf(d('2', 'x')), null);
    assert.deepEqual(sizesOf([d('8'), d('')]), [box(8)]);
    assert.equal(typeof sizesOf([d('8'), d('x')]), 'string');
  });

  it('wants units used and every leftover, or "nothing left"', () => {
    const s = (over: Partial<CutState>): CutState => ({ ...cutState('ft'), ...over });
    assert.ok('error' in cutBody(s({})));
    assert.ok('error' in cutBody(s({ used: '1' })));
    assert.ok('error' in cutBody(s({ used: '1', leftovers: [{ ...d('3'), locationId: null }] })));
    assert.deepEqual(cutBody(s({ used: '1', leftovers: [{ ...d('3'), locationId: 'r' }] })), {
      body: { used: 1, pieceIds: [], leftovers: [{ ...box(3), locationId: 'r' }] },
    });
    assert.deepEqual(cutBody(s({ used: '1', nothingLeft: true })), { body: { used: 1, pieceIds: [], nothingLeft: true } });
    assert.deepEqual(cutBody(s({ used: '0' })), { body: { used: 0, pieceIds: [] } });
    assert.ok('error' in cutBody(s({ used: '0', pieceIds: ['p'] })));
  });
});
