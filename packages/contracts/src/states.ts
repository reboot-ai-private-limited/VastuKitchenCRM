import { z } from 'zod';

/**
 * India's states and union territories with the standard two-letter codes (ISO 3166-2:IN). One
 * list for everything that takes a state, so professional tax, the Labour Welfare Fund, work
 * state and holidays always agree: a fixed national standard, not data anyone edits.
 */
export const INDIA_STATES = [
  { code: 'AN', name: 'Andaman and Nicobar Islands' },
  { code: 'AP', name: 'Andhra Pradesh' },
  { code: 'AR', name: 'Arunachal Pradesh' },
  { code: 'AS', name: 'Assam' },
  { code: 'BR', name: 'Bihar' },
  { code: 'CH', name: 'Chandigarh' },
  { code: 'CG', name: 'Chhattisgarh' },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: 'DL', name: 'Delhi' },
  { code: 'GA', name: 'Goa' },
  { code: 'GJ', name: 'Gujarat' },
  { code: 'HR', name: 'Haryana' },
  { code: 'HP', name: 'Himachal Pradesh' },
  { code: 'JK', name: 'Jammu and Kashmir' },
  { code: 'JH', name: 'Jharkhand' },
  { code: 'KA', name: 'Karnataka' },
  { code: 'KL', name: 'Kerala' },
  { code: 'LA', name: 'Ladakh' },
  { code: 'LD', name: 'Lakshadweep' },
  { code: 'MP', name: 'Madhya Pradesh' },
  { code: 'MH', name: 'Maharashtra' },
  { code: 'MN', name: 'Manipur' },
  { code: 'ML', name: 'Meghalaya' },
  { code: 'MZ', name: 'Mizoram' },
  { code: 'NL', name: 'Nagaland' },
  { code: 'OD', name: 'Odisha' },
  { code: 'PY', name: 'Puducherry' },
  { code: 'PB', name: 'Punjab' },
  { code: 'RJ', name: 'Rajasthan' },
  { code: 'SK', name: 'Sikkim' },
  { code: 'TN', name: 'Tamil Nadu' },
  { code: 'TG', name: 'Telangana' },
  { code: 'TR', name: 'Tripura' },
  { code: 'UP', name: 'Uttar Pradesh' },
  { code: 'UK', name: 'Uttarakhand' },
  { code: 'WB', name: 'West Bengal' },
] as const;

export type StateCode = (typeof INDIA_STATES)[number]['code'];
export const STATE_CODES = INDIA_STATES.map((s) => s.code) as [StateCode, ...StateCode[]];
const CODE_SET = new Set<string>(STATE_CODES);
export const isStateCode = (text: string): text is StateCode => CODE_SET.has(text);
/** A known state code. A plain string in the types (records keyed by state stay easy to use), checked on input. */
export const stateCodeSchema = z
  .string()
  .refine((t): boolean => isStateCode(t), 'Choose a state from the list');

/** Older or informal codes people have used, and what they mean now. */
const ALIASES: Record<string, StateCode> = {
  OR: 'OD',
  TS: 'TG',
  UT: 'UK',
  DN: 'DH',
  DD: 'DH',
  CT: 'CG',
  UA: 'UK',
};

/** "West Bengal (WB)", or the text itself when it is not a known code. */
export function stateLabel(code: string | null | undefined): string {
  if (!code) return '';
  const s = INDIA_STATES.find((x) => x.code === code);
  return s ? `${s.name} (${s.code})` : code;
}

/** A code from what was typed: a code in any case, an older code, or the full name. Null if unknown. */
export function toStateCode(text: string | null | undefined): StateCode | null {
  const t = (text ?? '').trim();
  if (!t) return null;
  const up = t.toUpperCase();
  const byCode = INDIA_STATES.find((s) => s.code === up);
  if (byCode) return byCode.code;
  if (ALIASES[up]) return ALIASES[up]!;
  return INDIA_STATES.find((s) => s.name.toLowerCase() === t.toLowerCase())?.code ?? null;
}
