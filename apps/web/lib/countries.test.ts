import {
  formatDisplayPhone,
  joinPhone,
  PHONE_COUNTRIES,
  phoneFieldChange,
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

describe('country-specific phone validation', () => {
  it('preserves formatted international pastes and reports short and long numbers', () => {
    setPhoneCountries([{ code: 'US', name: 'USA', dial: '+1', digits: 10 }]);
    const { dial, local } = phoneFieldChange('+91', '+1 (202) 555-0123');
    expect(phoneSchema.parse(joinPhone(dial, local))).toBe('+12025550123');
    expect(() => phoneSchema.parse('+1202555012')).toThrow('requires 10 digits. You entered 9');
    expect(() => phoneSchema.parse('+120255501234')).toThrow('requires 10 digits. You entered 11');
  });

  it('does not treat an incomplete international number as Indian', () => {
    setPhoneCountries([{ code: 'AE', name: 'UAE', dial: '+971', digits: 9 }]);
    expect(() => phoneSchema.parse('+9715012345')).toThrow('requires 9 digits. You entered 7');
    expect(phoneSchema.safeParse('+9751712345').success).toBe(false);
    expect(phoneSchema.safeParse('+9779812345678').success).toBe(true);
    expect(() => phoneSchema.parse('+9779512345678')).toThrow('96, 97 or 98');
    expect(() => phoneSchema.parse('+97591234567')).toThrow('Bhutan numbers');
    expect(() => phoneSchema.parse('5123456789')).toThrow('Indian mobile numbers');
  });

  it('keeps extra digits visible after a country change', () => {
    expect(splitPhone(joinPhone('+975', '1712345678')).local).toBe('1712345678');
    expect(splitPhone(joinPhone('+91', '98765432101')).local).toBe('98765432101');
  });
});
