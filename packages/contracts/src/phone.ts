import { z } from 'zod';

export interface PhoneCountry {
  /** Two letters, e.g. `IN`. */
  code: string;
  name: string;
  /** With the plus, e.g. `+91`. */
  dial: string;
  /** Length of the number without the country code. */
  digits: number;
  placeholder: string;
  /** No longer offered; numbers already saved stay valid. */
  archived?: boolean;
}
export type PhoneCountryCode = string;
export type PhoneDialCode = string;

/** Always there, each with its own number rule. */
export const BUILT_IN_PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { code: 'IN', name: 'India', dial: '+91', digits: 10, placeholder: '10-digit mobile' },
  { code: 'BT', name: 'Bhutan', dial: '+975', digits: 8, placeholder: '8-digit mobile' },
  { code: 'NP', name: 'Nepal', dial: '+977', digits: 10, placeholder: '10-digit mobile' },
];
const BUILT_IN = new Set(BUILT_IN_PHONE_COUNTRIES.map((c) => c.code));

/**
 * The live list: the built-ins plus what the Admin added in Settings. Filled in place by
 * `setPhoneCountries`, so whoever holds this array sees the current countries.
 */
export const PHONE_COUNTRIES: PhoneCountry[] = [...BUILT_IN_PHONE_COUNTRIES];

export function setPhoneCountries(
  list: ReadonlyArray<Omit<PhoneCountry, 'placeholder'> & { placeholder?: string }>,
): void {
  const next = BUILT_IN_PHONE_COUNTRIES.map((b) => {
    const saved = list.find((c) => c.code === b.code);
    return saved ? { ...b, name: saved.name, archived: saved.archived ?? false } : b;
  });
  for (const c of list) {
    if (BUILT_IN.has(c.code)) continue;
    next.push({ ...c, placeholder: c.placeholder ?? `${c.digits}-digit mobile` });
  }
  PHONE_COUNTRIES.splice(0, PHONE_COUNTRIES.length, ...next);
}

/** Added countries, longest dial code first so `+9715…` is not read as a shorter code. */
const added = () =>
  PHONE_COUNTRIES.filter((c) => !BUILT_IN.has(c.code)).sort((a, b) => b.dial.length - a.dial.length);
const fits = (c: PhoneCountry, v: string) =>
  v.startsWith(c.dial) && v.length === c.dial.length + c.digits && /^\+\d+$/.test(v);

const INDIA_RE = /^[6-9]\d{9}$/;
const BHUTAN_RE = /^\+975[1-8]\d{7}$/;
const NEPAL_RE = /^\+9779[6-8]\d{8}$/;

/**
 * Normalizes a phone number:
 * - India: stored as 10 plain digits (`9876543210`) for backward compatibility.
 * - Every other country: `+<code><number>` (`+97517123456`, `+9779841234567`).
 */
export function normalizePhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+')) {
    if (digits.startsWith('91') && digits.length === 12) return digits.slice(2);
    return `+${digits}`;
  }
  if (digits.startsWith('975') && digits.length === 11) return `+${digits}`;
  if (digits.startsWith('977') && digits.length === 13) return `+${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return digits.slice(2);
  // Without a plus only a number longer than an Indian mobile can be read as another country's.
  if (digits.length > 10 && added().some((c) => fits(c, `+${digits}`))) return `+${digits}`;
  return digits.replace(/^0/, '');
}

function phoneError(value: string): string {
  if (!value) return 'Enter a phone number.';
  const { dial, local } = splitPhone(value);
  const country = PHONE_COUNTRIES.find((c) => c.dial === dial);
  if (!country || (value.startsWith('+') && !value.startsWith(dial))) return 'Choose a supported country code.';
  if (local.length !== country.digits) {
    return `${country.name} (${dial}) requires ${country.digits} digits. You entered ${local.length}.`;
  }
  if (dial === '+975') return 'Bhutan numbers must start with 1–8.';
  if (dial === '+977') return 'Nepal mobile numbers must start with 96, 97 or 98.';
  return 'Indian mobile numbers must start with 6, 7, 8 or 9.';
}

export const phoneSchema = z
  .string()
  .transform(normalizePhoneInput)
  .pipe(
    z
      .string()
      .refine(
        (v) =>
          INDIA_RE.test(v) || BHUTAN_RE.test(v) || NEPAL_RE.test(v) || added().some((c) => fits(c, v)),
        (value) => ({ message: phoneError(value) }),
      ),
  );

/** Splits a stored or raw phone string into its country dial code and local digits. */
export function splitPhone(raw: string): { dial: PhoneDialCode; local: string } {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  const other = added().find(
    (c) => trimmed.startsWith(c.dial) || (digits.length > 10 && fits(c, `+${digits}`)),
  );
  if (other) {
    return { dial: other.dial, local: digits.slice(other.dial.length - 1) };
  }
  if (trimmed.startsWith('+975') || (digits.startsWith('975') && digits.length === 11)) {
    return { dial: '+975', local: digits.slice(3) };
  }
  if (trimmed.startsWith('+977') || (digits.startsWith('977') && digits.length === 13)) {
    return { dial: '+977', local: digits.slice(3) };
  }
  if (trimmed.startsWith('+91') || (digits.startsWith('91') && digits.length === 12)) {
    return { dial: '+91', local: digits.slice(2) };
  }
  return { dial: '+91', local: digits.replace(/^0/, '') };
}

/** Only infer a bare country code on bulk input, never while typing local digits. */
export function phoneFieldChange(dial: PhoneDialCode, raw: string, bulk = true) {
  const text = raw.trim().replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const digits = text.replace(/\D/g, '');
  const explicit = text.startsWith('+') || text.startsWith('00');
  const international = `+${text.startsWith('00') ? digits.slice(2) : digits}`;
  const current = PHONE_COUNTRIES.find((c) => c.dial === dial);
  if (explicit || (bulk && digits.length > (current?.digits ?? 10))) {
    const match = PHONE_COUNTRIES
      .filter((c) => !c.archived || c.dial === dial)
      .filter((c) => explicit ? international.startsWith(c.dial) : fits(c, international))
      .sort((a, b) => b.dial.length - a.dial.length)[0];
    if (match) return { dial: match.dial, local: international.slice(match.dial.length) };
  }
  return { dial, local: digits };
}

/** Joins a dial code and local digits into a value accepted by `phoneSchema`. */
export function joinPhone(dial: PhoneDialCode, local: string): string {
  const digits = local.replace(/\D/g, '');
  if (!digits) return '';
  return dial === '+91' && digits.length <= 10 ? digits : `${dial}${digits}`;
}

/** E.164 format (`+919876543210`, `+97517123456`, `+9779841234567`). */
export function toE164Phone(phone: string): string {
  const { dial, local } = splitPhone(phone);
  return local ? `${dial}${local}` : phone;
}

/** Digits-only international format for `https://wa.me/<digits>`. */
export function toWaDigits(phone: string): string {
  return toE164Phone(phone).replace(/\D/g, '');
}

/** Always includes country code (`+91 98765 43210`, `+975 1712 3456`, `+977 98412 34567`). */
export function formatInternationalPhone(phone: string): string {
  const { dial, local } = splitPhone(phone);
  if (dial === '+975' && local.length === 8) {
    return `+975 ${local.slice(0, 4)} ${local.slice(4)}`;
  }
  if (dial === '+977' && local.length === 10) {
    return `+977 ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  if (dial === '+91' && local.length === 10) {
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return added().some((c) => c.dial === dial) && local ? `${dial} ${local}` : phone;
}

/** Local format for India (`98765 43210`), international for Bhutan/Nepal (`+975 1712 3456`, `+977 98412 34567`). */
export function formatDisplayPhone(phone: string): string {
  const { dial, local } = splitPhone(phone);
  if (dial === '+91' && local.length === 10) {
    return `${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return formatInternationalPhone(phone);
}
