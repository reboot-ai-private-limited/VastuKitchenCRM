import { describe, expect, it } from 'vitest';
import { gratuity, noticeShortfall, serviceLength } from './exit.js';

describe('service length', () => {
  it('counts the last working day', () => {
    expect(serviceLength('2021-04-01', '2026-03-31')).toEqual({ years: 5, days: 0 });
    expect(serviceLength('2021-04-01', '2026-03-30')).toEqual({ years: 4, days: 364 });
    expect(serviceLength('2026-01-10', '2026-01-09')).toEqual({ years: 0, days: 0 });
  });
});

describe('gratuity', () => {
  it('5 years: 15/26 of monthly wages per year', () => {
    expect(gratuity('2021-04-01', '2026-03-31', 26000, 2_000_000)).toMatchObject({ eligible: true, years: 5, amount: 75000 });
  });
  it('4 years 240 days counts; a part year over 6 months rounds up', () => {
    // 4 years 250 days → eligible, paid for 5 years.
    const r = gratuity('2021-04-01', '2025-12-06', 26000, 2_000_000);
    expect(r).toMatchObject({ eligible: true, years: 5, amount: 75000 });
  });
  it('under 5 years: nothing', () => {
    expect(gratuity('2023-04-01', '2026-03-31', 26000, 2_000_000)).toMatchObject({ eligible: false, amount: 0 });
  });
  it('capped', () => {
    expect(gratuity('1990-01-01', '2026-01-01', 2_000_000, 2_000_000).amount).toBe(2_000_000);
  });
});

describe('notice', () => {
  it('days served and short, unless waived', () => {
    expect(noticeShortfall('2026-11-01', '2026-11-15', 30, false)).toEqual({ served: 15, short: 15 });
    expect(noticeShortfall('2026-11-01', '2026-11-30', 30, false)).toEqual({ served: 30, short: 0 });
    expect(noticeShortfall('2026-11-01', '2026-11-10', 30, true)).toEqual({ served: 10, short: 0 });
  });
});
