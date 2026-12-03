import { describe, expect, it } from 'vitest';
import { cellOf, cellText, withCell, type EntOverride } from './hr-entitlement';

const CL = { code: 'CL', accrualDays: 12 };
const company: EntOverride[] = [{ typeCode: 'SL', accrualDays: 8 }];

describe('leave by designation', () => {
  it('reads a cell from the rule, or the leave type when there is none', () => {
    expect(cellOf(CL, null)).toEqual({ eligible: true, days: 12, extras: false });
    expect(cellOf(CL, [{ typeCode: 'CL', accrualDays: 15, carryForwardMax: 5 }])).toEqual({
      eligible: true,
      days: 15,
      extras: true,
    });
    expect(cellText(cellOf(CL, [{ typeCode: 'CL', eligible: false }]))).toBe('—');
    expect(cellText(cellOf(CL, []))).toBe('12');
  });

  it("starts the first edit as a copy of the company's rule", () => {
    const out = withCell(null, company, 'CL', { typeCode: 'CL', accrualDays: 15 });
    expect(out).toEqual([
      { typeCode: 'CL', accrualDays: 15 },
      { typeCode: 'SL', accrualDays: 8 },
    ]);
    expect(company).toHaveLength(1);
  });

  it("goes back to the company's value for one type", () => {
    const row: EntOverride[] = [
      { typeCode: 'SL', accrualDays: 3 },
      { typeCode: 'CL', accrualDays: 15 },
    ];
    expect(withCell(row, company, 'SL', null)).toEqual([
      { typeCode: 'CL', accrualDays: 15 },
      { typeCode: 'SL', accrualDays: 8 },
    ]);
    expect(withCell(row, company, 'CL', null)).toEqual([{ typeCode: 'SL', accrualDays: 3 }]);
  });
});
