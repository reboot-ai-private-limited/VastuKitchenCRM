import { describe, expect, it } from 'vitest';
import { overtimePolicySchema } from '@vastu/contracts';
import { simpleOvertime } from './migrate-simple-overtime.js';

const OLD = {
  mode: 'PAY',
  standardMinutes: 540,
  minMinutesToCount: 30,
  roundTo: 15,
  multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 },
  rateBase: 'FIXED',
  divisorDays: 26,
  fixedPerHour: 150,
  caps: { dayMinutes: null, weekMinutes: null, monthMinutes: 3000 },
};

describe('migrating overtime to one simple rule', () => {
  it('keeps on/off and the standard day, and gets a fixed rate an hour', () => {
    const n = simpleOvertime(OLD);
    expect(n).toEqual({ mode: 'PAY', standardMinutes: 540, ratePerHour: 150 });
    expect(overtimePolicySchema.parse(n)).toEqual(n);
  });
  it('the default (off) comes out valid, and odd values are held in range', () => {
    expect(simpleOvertime({ mode: 'OFF', standardMinutes: 480, multipliers: { WORKING_DAY: 2, WEEKLY_OFF: 2, HOLIDAY: 2 } })).toEqual({ mode: 'OFF', standardMinutes: 480, ratePerHour: 100 });
    expect(simpleOvertime({}).ratePerHour).toBe(100);
    expect(simpleOvertime({ standardMinutes: 5000 }).standardMinutes).toBe(960);
  });
});
