import {
  formatDisplayPhone,
  joinPhone,
  PHONE_COUNTRIES,
  phoneSchema,
  setPhoneCountries,
  splitPhone,
  toWaDigits,
} from '@vastu/contracts';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => setPhoneCountries([]));

describe('countries added in Settings', () => {
  it('are refused until added', () => {
    expect(phoneSchema.safeParse('+971501234567').success).toBe(false);
  });

  it('are accepted, stored and shown with their own code', () => {
    setPhoneCountries([{ code: 'AE', name: 'UAE', dial: '+971', digits: 9 }]);
    expect(phoneSchema.parse('+971 50 123 4567')).toBe('+971501234567');
    expect(phoneSchema.parse('971501234567')).toBe('+971501234567');
    expect(splitPhone('+971501234567')).toEqual({ dial: '+971', local: '501234567' });
    expect(joinPhone('+971', '501234567')).toBe('+971501234567');
    expect(formatDisplayPhone('+971501234567')).toBe('+971 501234567');
    expect(toWaDigits('+971501234567')).toBe('971501234567');
    expect(phoneSchema.safeParse('+97150123456').success).toBe(false);
  });

  it('leave India, Bhutan and Nepal as they were', () => {
    setPhoneCountries([{ code: 'AE', name: 'UAE', dial: '+971', digits: 9 }]);
    expect(phoneSchema.parse('+91 98765 43210')).toBe('9876543210');
    expect(phoneSchema.parse('9715012345')).toBe('9715012345');
    expect(phoneSchema.parse('+975 1712 3456')).toBe('+97517123456');
    expect(PHONE_COUNTRIES.map((c) => c.code)).toEqual(['IN', 'BT', 'NP', 'AE']);
  });
});
