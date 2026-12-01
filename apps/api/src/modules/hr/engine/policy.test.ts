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
