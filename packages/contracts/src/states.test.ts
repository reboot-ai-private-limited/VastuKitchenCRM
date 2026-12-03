import { describe, expect, it } from 'vitest';
import { employeeProfileSchema } from './hrPolicy.js';
import { INDIA_STATES, stateCodeSchema, stateLabel, toStateCode } from './states.js';

describe('India states', () => {
  it('has 36 states and territories with unique two-letter codes', () => {
    expect(INDIA_STATES).toHaveLength(36);
    expect(new Set(INDIA_STATES.map((s) => s.code)).size).toBe(36);
    expect(INDIA_STATES.every((s) => /^[A-Z]{2}$/.test(s.code))).toBe(true);
  });
  it('validates and labels codes', () => {
    expect(stateCodeSchema.safeParse('WB').success).toBe(true);
    expect(stateCodeSchema.safeParse('wb').success).toBe(false);
    expect(stateCodeSchema.safeParse('XX').success).toBe(false);
    expect(stateLabel('MH')).toBe('Maharashtra (MH)');
    expect(stateLabel('XX')).toBe('XX');
  });
  it('reads what people typed', () => {
    expect(toStateCode(' wb ')).toBe('WB');
    expect(toStateCode('west bengal')).toBe('WB');
    expect(toStateCode('OR')).toBe('OD');
    expect(toStateCode('TS')).toBe('TG');
    expect(toStateCode('nowhere')).toBeNull();
  });
});

describe('where states are used', () => {
  it('a work state must be on the list', () => {
    const f = employeeProfileSchema.shape.workState;
    expect(f.safeParse('WB').success).toBe(true);
    expect(f.safeParse(null).success).toBe(true);
    expect(f.safeParse('West Bengal').success).toBe(false);
    expect(f.safeParse('XX').success).toBe(false);
  });
});
