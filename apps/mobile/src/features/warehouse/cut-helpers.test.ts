import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRecut, restOfBar, sizesOf } from './cut-helpers';

describe('cut helpers', () => {
  const d = (ft: string, wft = '', inch = '') => ({ length: { ft, inch }, width: { ft: wft, inch: '' } });
  it('reads sizes and what is left of a bar', () => {
    assert.deepEqual(sizesOf([d('8'), d(''), d('2,5')], false), { lengths: [8, 2.5] });
    assert.equal(sizesOf([d('8'), d('x')], false), null);
    assert.deepEqual(sizesOf([d('4', '', '3')], false), { lengths: [4.25] });
    assert.deepEqual(sizesOf([d('4', '2')], true), { lengths: [4], widths: [2] });
    assert.equal(sizesOf([d('4')], true), null);
    assert.equal(restOfBar(20, [8]), 12);
    assert.equal(restOfBar(20, [12, 9]), -1);
  });
  it('cuts a piece: used, split, never more than it has', () => {
    const bar = { length: 13 };
    assert.deepEqual(parseRecut(bar, d('5'), [d('')]), { ok: true, body: { used: 5, split: [], note: null } });
    assert.deepEqual(parseRecut(bar, d(''), [d('6'), d('7')]), { ok: true, body: { used: null, split: [6, 7], note: null } });
    assert.equal(parseRecut(bar, d(''), [d('')]).ok, false);
    assert.equal(parseRecut(bar, d('10'), [d('4')]).ok, false);
    const sheet = { length: 4, width: 6 };
    assert.deepEqual(parseRecut(sheet, d('4', '2'), [d('4', '4')]), { ok: true, body: { used: 4, split: [4], usedWidth: 2, splitWidths: [4], note: null } });
    assert.equal(parseRecut(sheet, d('5', '5'), []).ok, false);
  });
});
