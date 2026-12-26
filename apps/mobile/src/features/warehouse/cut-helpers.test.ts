import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blankDraft, boxOf, cutBody, cutState, cutsOf, sizesOf, type CutState } from './cut-helpers';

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

  it('wants every leftover, or "nothing left"', () => {
    const s = (over: Partial<CutState>): CutState => ({ ...cutState('pcs'), ...over });
    assert.ok('error' in cutBody(s({})));
    assert.ok('error' in cutBody(s({ leftovers: [{ ...d('3'), locationId: null }] })));
    assert.deepEqual(cutBody(s({ leftovers: [{ ...d('3'), locationId: 'r' }] })), { body: { pieceIds: [], leftovers: [{ ...box(3), locationId: 'r' }] } });
    assert.deepEqual(cutBody(s({ nothingLeft: true, pieceIds: ['p'] })), { body: { pieceIds: ['p'], nothingLeft: true } });
  });

  it('takes the boxes from the unit', () => {
    assert.equal(blankDraft('m').unit, 'm');
    assert.equal(blankDraft('Sheet').unit, 'ft');
  });

  it('sends the cuts typed, and refuses a half typed one', () => {
    assert.deepEqual(cutsOf([{ ...d('4', '2'), count: '3' }, { ...d(''), count: '1' }]), [{ size: box(4, 2), count: 3 }]);
    assert.equal(cutsOf([{ ...d('4'), count: '' }]), null);
    assert.equal(cutsOf([{ ...d('', '2'), count: '1' }]), null);
  });
});
