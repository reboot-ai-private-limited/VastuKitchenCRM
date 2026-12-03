import { describe, expect, it } from 'vitest';
import type { SalaryComponentDto } from '@vastu/contracts';
import { codeFromName, dependents, describeCalc, hm, parseCtc, parseHours } from './hr-salary';

const all: SalaryComponentDto[] = [
  {
    code: 'BASIC',
    name: 'Basic',
    kind: 'EARNING',
    calc: { type: 'PERCENT_OF', percent: 30, of: ['CTC'] },
  },
  {
    code: 'FDA',
    name: 'FDA',
    kind: 'EARNING',
    calc: { type: 'PERCENT_OF', percent: 10, of: ['BASIC'] },
  },
  {
    code: 'EPF',
    name: 'EPF',
    kind: 'DEDUCTION',
    calc: { type: 'STATUTORY', handler: 'EPF', base: ['BASIC', 'FDA'] },
  },
  {
    code: 'BONUS',
    name: 'Bonus',
    kind: 'EARNING',
    calc: { type: 'FORMULA', expr: 'min(BASIC, 7000)' },
  },
];

describe('salary helpers', () => {
  it('describes rules like the brief', () => {
    expect(describeCalc(all[0]!.calc, all)).toBe('30% of CTC');
    expect(describeCalc(all[1]!.calc, all)).toBe('10% of Basic');
    expect(describeCalc(all[2]!.calc, all)).toBe('EPF (employee) on Basic + FDA');
    expect(describeCalc({ type: 'FIXED', amount: 0, per: 'YEAR' })).toBe('Fixed ₹0 a year');
    expect(describeCalc({ type: 'BALANCE' })).toBe('The rest of the CTC');
    expect(describeCalc({ type: 'STATUTORY', handler: 'PTAX' })).toContain(
      'professional tax slabs',
    );
  });

  it('makes unique, valid codes from names', () => {
    expect(codeFromName('House Rent Allowance', [])).toBe('HOUSE_RENT_ALLOWANCE');
    expect(codeFromName('Basic', ['BASIC'])).toBe('BASIC_2');
    expect(codeFromName('2nd allowance', [])).toBe('C_2ND_ALLOWANCE');
    expect(codeFromName('Gross', [])).toBe('GROSS_X');
    expect(codeFromName('—', [])).toBe('COMPONENT');
  });

  it('finds what refers to a component', () => {
    expect(dependents('BASIC', all)).toEqual(['FDA', 'EPF', 'Bonus']);
    expect(dependents('FDA', all)).toEqual(['EPF']);
    expect(dependents('BONUS', all)).toEqual([]);
  });

  it('reads CTCs the way people type them', () => {
    expect(parseCtc('3,00,000')).toBe(300000);
    expect(parseCtc('₹ 4.5 L')).toBe(450000);
    expect(parseCtc('1.2cr')).toBe(12000000);
    expect(parseCtc('600k')).toBe(600000);
    expect(parseCtc('abc')).toBeNull();
    expect(parseCtc('')).toBeNull();
  });
});

describe('overtime hours', () => {
  it('shows minutes as hours', () => {
    expect(hm(390)).toBe('6h 30m');
    expect(hm(45)).toBe('45m');
    expect(hm(120)).toBe('2h');
    expect(hm(0)).toBe('0h');
  });
  it('reads hours the way people type them', () => {
    expect(parseHours('2.5')).toBe(150);
    expect(parseHours('2:30')).toBe(150);
    expect(parseHours('')).toBe(0);
    expect(parseHours('abc')).toBeNull();
    expect(parseHours('-1')).toBeNull();
    expect(parseHours('2:75')).toBeNull();
  });
});
