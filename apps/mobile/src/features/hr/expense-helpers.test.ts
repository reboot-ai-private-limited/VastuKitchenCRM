import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expenseState } from './expense-helpers';

const base = { status: 'APPROVED' as const, paid: null, payMode: 'SEPARATE' as const, payslipMonth: null, decisionNote: null };

test('an approved claim says how it will be paid', () => {
  assert.equal(expenseState(base).detail, 'HR will pay it separately');
  assert.equal(expenseState({ ...base, payMode: 'SALARY' }).detail, 'Comes with your next salary');
});

test('paid wins over everything else', () => {
  const s = expenseState({ ...base, paid: { via: 'PAYSLIP', on: '2026-12-05', reference: null } });
  assert.equal(s.label, 'Paid');
  assert.match(s.detail, /with salary/);
});
