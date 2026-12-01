import { describe, expect, it } from 'vitest';
import { annualTax, financialYear, INCOME_TAX_DEFAULTS as T, monthlyTds } from './incomeTax.js';

describe('annual tax, new regime', () => {
  it('nothing up to ₹12.75 lakh salary (₹12 lakh taxable)', () => {
    expect(annualTax(1_275_000, T).tax).toBe(0);
    expect(annualTax(600_000, T).tax).toBe(0);
  });
  it('marginal relief just above the rebate', () => {
    // Taxable 12,10,000: slab tax 61,500 but capped at the 10,000 above 12 lakh; + 4% cess.
    expect(annualTax(1_285_000, T)).toMatchObject({ taxable: 1_210_000, tax: 10_400 });
  });
  it('slabs above', () => {
    // Taxable 16,00,000: 20,000 + 40,000 + 60,000 = 1,20,000; + 4% = 1,24,800.
    expect(annualTax(1_675_000, T).tax).toBe(124_800);
    // Taxable 25,00,000: 20k + 40k + 60k + 80k + 1L + 30k = 3,30,000; + 4% = 3,43,200.
    expect(annualTax(2_575_000, T).tax).toBe(343_200);
  });
});

describe('financial year', () => {
  it('April to March', () => {
    expect(financialYear('2026-04')).toEqual({ label: '2026-27', firstMonth: '2026-04', monthsLeft: 12 });
    expect(financialYear('2026-11')).toEqual({ label: '2026-27', firstMonth: '2026-04', monthsLeft: 5 });
    expect(financialYear('2027-03')).toEqual({ label: '2026-27', firstMonth: '2026-04', monthsLeft: 1 });
    expect(financialYear('2027-01').label).toBe('2026-27');
  });
});

describe('monthly TDS', () => {
  it('spreads the year over the months left, net of what was taken', () => {
    // ₹1,40,000 a month from April: projected 16,80,000 → taxable 16,05,000 → 1,21,000 + 4% = 1,25,840.
    const april = monthlyTds({ month: '2026-04', paidSoFar: 0, tdsSoFar: 0, thisMonthGross: 140_000, monthlyGross: 140_000, cfg: T });
    expect(april.annual).toBe(125_840);
    expect(april.tds).toBe(10_487);
    // November, with 7 months taken at 10,487.
    const nov = monthlyTds({ month: '2026-11', paidSoFar: 980_000, tdsSoFar: 73_409, thisMonthGross: 140_000, monthlyGross: 140_000, cfg: T });
    expect(nov.tds).toBe(Math.round((125_840 - 73_409) / 5));
  });
  it('nothing below the rebate', () => {
    expect(monthlyTds({ month: '2026-11', paidSoFar: 0, tdsSoFar: 0, thisMonthGross: 50_000, monthlyGross: 50_000, cfg: T }).tds).toBe(0);
  });
});
