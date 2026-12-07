import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PermissionRow } from '@vastu/contracts';
import {
  balanceAfter,
  formatQty,
  itemFormProblem,
  movementProblem,
  parseQty,
  signedQty,
  stockAccess,
  stepQty,
} from './stock-helpers';

const row = (level: 'NONE' | 'VIEW' | 'EDIT') =>
  ({ stocks: { level, scope: 'ALL' } }) as unknown as PermissionRow;

describe('stockAccess', () => {
  it('follows the permissions row, not the role', () => {
    assert.deepEqual(stockAccess('OFFICE', row('NONE')), { view: false, edit: false });
    assert.deepEqual(stockAccess('FACTORY', row('VIEW')), { view: true, edit: false });
    assert.deepEqual(stockAccess('SALES', row('EDIT')), { view: true, edit: true });
  });

  it('uses the default roles until the row has loaded', () => {
    assert.deepEqual(stockAccess('ADMIN', undefined), { view: true, edit: true });
    assert.deepEqual(stockAccess('OFFICE', undefined), { view: true, edit: true });
    assert.deepEqual(stockAccess('SALES', undefined), { view: false, edit: false });
  });

  it('never opens for a customer or a signed-out phone', () => {
    assert.deepEqual(stockAccess('CUSTOMER', row('EDIT')), { view: false, edit: false });
    assert.deepEqual(stockAccess(undefined, undefined), { view: false, edit: false });
  });
});

describe('quantities', () => {
  it('parses whole and decimal numbers only', () => {
    assert.equal(parseQty(' 12 '), 12);
    assert.equal(parseQty('2.5'), 2.5);
    assert.equal(parseQty('0'), 0);
    for (const bad of ['', '.', '-1', '1,5', 'abc', '1e3', '2000000']) {
      assert.equal(parseQty(bad), null, bad);
    }
  });

  it('formats without floating point tails', () => {
    assert.equal(formatQty(0.1 + 0.2), '0.3');
    assert.equal(formatQty(12), '12');
  });

  it('steps by one and never below zero', () => {
    assert.equal(stepQty('', 1), '1');
    assert.equal(stepQty('2.5', 1), '3.5');
    assert.equal(stepQty('0.5', -1), '0');
  });
});

describe('movements', () => {
  it('works out the balance after saving', () => {
    assert.equal(balanceAfter('IN', 10, 4), 14);
    assert.equal(balanceAfter('OUT', 10, 4), 6);
    assert.equal(balanceAfter('ADJUST', 10, 4), 4);
  });

  it('refuses zero in or out, and taking out more than there is', () => {
    assert.ok(movementProblem('IN', 10, 0, 'pcs'));
    assert.ok(movementProblem('OUT', 10, 0, 'pcs'));
    assert.equal(movementProblem('OUT', 10, 11, 'pcs'), 'Only 10 pcs in stock.');
    assert.equal(movementProblem('OUT', 10, 10, 'pcs'), null);
    assert.equal(movementProblem('ADJUST', 10, 0, 'pcs'), null);
  });

  it('signs history quantities', () => {
    assert.equal(signedQty('IN', 4), '+4');
    assert.equal(signedQty('OUT', 4), '−4');
    assert.equal(signedQty('ADJUST', -3), '−3');
    assert.equal(signedQty('ADJUST', 3), '+3');
    assert.equal(signedQty('ADJUST', 0), '0');
  });
});

describe('itemFormProblem', () => {
  const ok = { name: 'Hinge', minLevel: '', rate: '', openingQuantity: '' };

  it('needs a name and valid numbers', () => {
    assert.equal(itemFormProblem(ok), null);
    assert.ok(itemFormProblem({ ...ok, name: '  ' }));
    assert.ok(itemFormProblem({ ...ok, minLevel: 'x' }));
    assert.ok(itemFormProblem({ ...ok, rate: '10.5' }));
    assert.ok(itemFormProblem({ ...ok, openingQuantity: '-2' }));
  });
});
