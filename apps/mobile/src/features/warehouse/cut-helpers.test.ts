import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lengthsOf, parseRecut, restOfBar } from './cut-helpers';

describe('cut helpers', () => {
  it('reads lengths and what is left of a bar', () => {
    assert.deepEqual(lengthsOf(['8', '', '2,5']), [8, 2.5]);
    assert.equal(lengthsOf(['8', 'x']), null);
    assert.equal(lengthsOf(['']), null);
    assert.equal(restOfBar(20, [8]), 12);
    assert.equal(restOfBar(20, [12, 9]), -1);
  });
  it('cuts a piece: used, split, never more than it has', () => {
    assert.deepEqual(parseRecut(13, '5', ['']), { ok: true, body: { used: 5, split: [], note: null } });
    assert.deepEqual(parseRecut(13, '', ['6', '7']), { ok: true, body: { used: null, split: [6, 7], note: null } });
    assert.equal(parseRecut(13, '', ['']).ok, false);
    assert.equal(parseRecut(13, '10', ['4']).ok, false);
  });
});
