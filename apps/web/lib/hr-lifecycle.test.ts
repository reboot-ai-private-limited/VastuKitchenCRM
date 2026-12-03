import { describe, expect, it } from 'vitest';
import { alertText, suggestedLastDay } from './hr-lifecycle';

describe('lifecycle helpers', () => {
  it('last working day from the notice period', () => {
    expect(suggestedLastDay('2026-11-01', 30)).toBe('2026-11-30');
    expect(suggestedLastDay('2026-11-01', 0)).toBe('2026-11-01');
  });
  it('alerts in words', () => {
    expect(alertText({ kind: 'PROBATION_ENDING', daysLeft: 10 })).toBe('Probation ends in 10 days');
    expect(alertText({ kind: 'PROBATION_OVERDUE', daysLeft: -1 })).toBe(
      'Probation ended 1 day ago: confirm or extend',
    );
    expect(alertText({ kind: 'LEAVING', daysLeft: 0 })).toBe('Leaving today');
    expect(alertText({ kind: 'SETTLEMENT_DUE', daysLeft: -2 })).toBe(
      'Left 2 days ago: final settlement due',
    );
  });
});
