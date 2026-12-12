import { describe, expect, it } from 'vitest';
import { matchesProbation, probationOf } from './hr-probation';

const today = '2026-12-12';
describe('probationOf', () => {
  it('confirmed wins over any date', () => {
    expect(probationOf({ confirmedOn: '2026-06-01', probationEndsOn: '2027-01-01' }, today)).toEqual({ state: 'CONFIRMED', days: null });
  });
  it('no end date means none', () => {
    expect(probationOf({ confirmedOn: null, probationEndsOn: null }, today).state).toBe('NONE');
  });
  it('counts the days and flags the last 30 as soon', () => {
    expect(probationOf({ confirmedOn: null, probationEndsOn: '2027-06-11' }, today)).toEqual({ state: 'ON', days: 181 });
    expect(probationOf({ confirmedOn: null, probationEndsOn: '2027-01-11' }, today)).toEqual({ state: 'SOON', days: 30 });
    expect(probationOf({ confirmedOn: null, probationEndsOn: '2026-12-12' }, today)).toEqual({ state: 'SOON', days: 0 });
  });
  it('past the end and unconfirmed is overdue', () => {
    expect(probationOf({ confirmedOn: null, probationEndsOn: '2026-12-01' }, today)).toEqual({ state: 'OVERDUE', days: -11 });
  });
});

describe('matchesProbation', () => {
  it('filters', () => {
    const soon = { state: 'SOON', days: 5 } as const;
    expect(matchesProbation('ON', soon)).toBe(true);
    expect(matchesProbation('SOON', soon)).toBe(true);
    expect(matchesProbation('OVERDUE', soon)).toBe(false);
    expect(matchesProbation('ON', { state: 'CONFIRMED', days: null })).toBe(false);
    expect(matchesProbation('ALL', { state: 'NONE', days: null })).toBe(true);
  });
});
