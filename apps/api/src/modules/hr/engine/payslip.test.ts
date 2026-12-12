import { describe, expect, it } from 'vitest';
import { computeStructure, INDIA_STATUTORY_DEFAULTS as IN } from './index.js';
import { TEST_STRUCTURES } from './testStructures.js';
import { prorateSalary, prorationFactor } from './payslip.js';

const basic30 = TEST_STRUCTURES['basic-30']!;
const fullOf = (ctc: number) => Object.fromEntries(computeStructure({ ctcAnnual: ctc, components: basic30, statutory: IN }).lines.map((l) => [l.code, l.monthly]));
const amount = (r: ReturnType<typeof prorateSalary>, code: string) => r.lines.find((l) => l.code === code)!.amount / 100;

describe('proration factor', () => {
  it('per basis', () => {
    const m = { days: 30, workingDays: 25, lopDays: 2.5 };
    expect(prorationFactor('WORKING_DAYS', m).factor).toBeCloseTo(22.5 / 25);
    expect(prorationFactor('CALENDAR_DAYS', m).factor).toBeCloseTo(27.5 / 30);
    expect(prorationFactor('FIXED_26', m).factor).toBeCloseTo(23.5 / 26);
    expect(prorationFactor('WORKING_DAYS', { ...m, lopDays: 0 })).toEqual({ factor: 1, explain: 'Full month' });
    expect(prorationFactor('FIXED_26', { ...m, lopDays: 40 }).factor).toBe(0);
    expect(prorationFactor('WORKING_DAYS', m).explain).toBe('22.5 of 25 days paid (2.5 loss of pay)');
  });
});

describe('prorating a salary', () => {
  it('a full month pays the frozen structure exactly', () => {
    const r = prorateSalary({ components: basic30, full: fullOf(300000), statutory: IN, factor: 1, factorExplain: 'Full month' });
    expect(amount(r, 'BASIC')).toBe(7500);
    expect(amount(r, 'EPF')).toBe(990);
    expect(r.totals).toEqual({ gross: 2_500_000, deductions: 114_000, employer: 0, net: 2_386_000 });
  });

  it('loss of pay scales earnings and re-works EPF and PT on what is paid', () => {
    // 20 of 25 working days paid.
    const r = prorateSalary({ components: basic30, full: fullOf(300000), statutory: IN, factor: 0.8, factorExplain: '20 of 25 days paid' });
    expect(amount(r, 'BASIC')).toBe(6000);
    expect(amount(r, 'FDA')).toBe(600);
    expect(amount(r, 'EPF')).toBe(792); // 12% of 6,600
    expect(amount(r, 'PTAX')).toBe(150); // gross 20,000 → top slab
    // Each part is rounded to the rupee (3,981.6 → 3,982 …), so the total can be a rupee off 80%.
    expect(r.totals.gross).toBe(2_000_100);
    expect(r.lines.find((l) => l.code === 'BASIC')!.explain).toContain('20 of 25 days paid');
  });

  it('a lower gross can drop into a lower professional tax slab', () => {
    const r = prorateSalary({ components: basic30, full: fullOf(300000), statutory: IN, factor: 0.5, factorExplain: 'half' });
    expect(amount(r, 'PTAX')).toBe(110); // gross 12,500
  });

  it('ESI follows the coverage passed in, not the reduced gross', () => {
    const notCovered = prorateSalary({ components: basic30, full: fullOf(300000), statutory: IN, factor: 0.5, factorExplain: 'half', context: { esiCovered: false } });
    expect(amount(notCovered, 'ESI')).toBe(0);
  });

  it('a component can opt out of proration', () => {
    const comps = basic30.map((c) => (c.code === 'CONVEYANCE' ? { ...c, prorated: false } : c));
    const r = prorateSalary({ components: comps, full: fullOf(300000), statutory: IN, factor: 0.5, factorExplain: 'half' });
    expect(amount(r, 'CONVEYANCE')).toBe(3192);
  });
});
