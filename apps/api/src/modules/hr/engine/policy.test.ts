import { describe, expect, it } from 'vitest';
import { resolvePolicy, samePayload, type PolicyVersion } from './policy.js';

const v = (level: PolicyVersion<string>['scope']['level'], ref: string | null, from: string, payload: string) => ({
  scope: { level, ref },
  effectiveFrom: from,
  payload,
});

describe('resolvePolicy', () => {
  const versions = [
    v('ORG', null, '2026-01-01', 'org-jan'),
    v('ORG', null, '2026-10-28', 'org-oct'),
    v('ROLE', 'SALES', '2026-06-01', 'sales-jun'),
    v('EMPLOYEE', 'u1', '2026-11-01', 'u1-nov'),
  ];

  it('falls back to the default before anything starts', () => {
    expect(resolvePolicy(versions, 'default', '2025-12-31')).toEqual({ payload: 'default', version: null });
  });

  it('takes the latest org version on or before the date (start date inclusive)', () => {
    expect(resolvePolicy(versions, 'd', '2026-10-27').payload).toBe('org-jan');
    expect(resolvePolicy(versions, 'd', '2026-10-28').payload).toBe('org-oct');
  });

  it('prefers the most specific scope in force', () => {
    expect(resolvePolicy(versions, 'd', '2026-07-01', { role: 'SALES' }).payload).toBe('sales-jun');
    expect(resolvePolicy(versions, 'd', '2026-05-01', { role: 'SALES' }).payload).toBe('org-jan');
    expect(resolvePolicy(versions, 'd', '2026-11-05', { role: 'SALES', employeeId: 'u1' }).payload).toBe('u1-nov');
    expect(resolvePolicy(versions, 'd', '2026-11-05', { role: 'HR', employeeId: 'u2' }).payload).toBe('org-oct');
  });
});

describe('samePayload', () => {
  it('ignores key order and undefined keys', () => {
    expect(samePayload({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1, d: undefined })).toBe(true);
    expect(samePayload({ a: 1 }, { a: 2 })).toBe(false);
    expect(samePayload([1, 2], { 0: 1, 1: 2 })).toBe(false);
  });
});

describe('explainPolicy', () => {
  const versions = [
    { scope: { level: 'ORG' as const, ref: null }, effectiveFrom: '2026-01-01', payload: 'org' },
    { scope: { level: 'DESIGNATION' as const, ref: 'Senior Designer' }, effectiveFrom: '2026-03-01', payload: 'senior' },
    { scope: { level: 'EMPLOYEE' as const, ref: 'u1' }, effectiveFrom: '2026-06-01', payload: 'u1' },
  ];
  it('says which scope decided and what it looked at', async () => {
    const { explainPolicy } = await import('./policy.js');
    const who = { employeeId: 'u1', designation: 'Senior Designer', role: 'DESIGNER', employmentType: 'SALARIED' };
    const e = explainPolicy(versions, 'default', '2026-07-01', who);
    expect(e.payload).toBe('u1');
    expect(e.chain.map((c) => [c.level, c.won])).toEqual([['EMPLOYEE', true], ['DESIGNATION', false], ['ROLE', false], ['EMPLOYMENT_TYPE', false], ['ORG', false]]);
    expect(explainPolicy(versions, 'default', '2026-04-01', who).payload).toBe('senior');
    expect(explainPolicy(versions, 'default', '2025-01-01', who)).toMatchObject({ payload: 'default', version: null });
    // No designation: that level is skipped, not shown as empty.
    expect(explainPolicy(versions, 'd', '2026-04-01', { employeeId: 'u9' }).chain.map((c) => c.level)).toEqual(['EMPLOYEE', 'ORG']);
  });
});
