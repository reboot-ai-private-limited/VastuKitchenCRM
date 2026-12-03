import type { ComponentCalcDto, SalaryComponentDto } from '@vastu/contracts';
import { formatINR } from './format';

/** Pure helpers for salary templates and CTCs (tested in hr-salary.test.ts). */

export const KIND_LABEL: Record<SalaryComponentDto['kind'], string> = {
  EARNING: 'Earning',
  DEDUCTION: 'Deduction',
  EMPLOYER_CONTRIBUTION: 'Employer contribution',
};

export const HANDLER_LABEL: Record<
  Extract<ComponentCalcDto, { type: 'STATUTORY' }>['handler'],
  string
> = {
  EPF: 'EPF (employee)',
  EPF_EMPLOYER: 'EPF (employer)',
  ESI: 'ESI (employee)',
  ESI_EMPLOYER: 'ESI (employer)',
  PTAX: 'Professional tax',
  LWF: 'Labour Welfare Fund (employee)',
  LWF_EMPLOYER: 'Labour Welfare Fund (employer)',
};

export const CALC_LABEL: Record<ComponentCalcDto['type'], string> = {
  PERCENT_OF: 'A percentage of',
  FIXED: 'A fixed amount',
  BALANCE: 'The rest of the CTC',
  FORMULA: 'A formula',
  STATUTORY: 'Statutory (from HR settings)',
};

/** Rupees with paise when there are any: ₹0.00 stays readable, ₹7,500 stays short. */
export const rupeesOf = (paise: number): string => formatINR(paise / 100);

const named = (codes: string[], all: SalaryComponentDto[]): string =>
  codes.map((c) => (c === 'CTC' ? 'CTC' : (all.find((x) => x.code === c)?.name ?? c))).join(' + ');

/** "30% of CTC", "Fixed ₹0 a year", "The rest of the CTC", "12% of Basic + FDA (EPF)". */
export function describeCalc(calc: ComponentCalcDto, all: SalaryComponentDto[] = []): string {
  switch (calc.type) {
    case 'FIXED':
      return `Fixed ${formatINR(calc.amount)} a ${calc.per === 'YEAR' ? 'year' : 'month'}`;
    case 'PERCENT_OF':
      return `${+calc.percent.toFixed(4)}% of ${named(calc.of, all)}`;
    case 'FORMULA':
      return calc.expr;
    case 'BALANCE':
      return 'The rest of the CTC';
    case 'STATUTORY':
      if (calc.handler === 'PTAX') return 'From the professional tax slabs in HR settings';
      if (calc.handler === 'LWF' || calc.handler === 'LWF_EMPLOYER')
        return `${HANDLER_LABEL[calc.handler]}: by work state, in its months`;
      if (calc.handler === 'ESI' || calc.handler === 'ESI_EMPLOYER')
        return `${HANDLER_LABEL[calc.handler]} on gross, while within the ESI ceiling`;
      return `${HANDLER_LABEL[calc.handler]} on ${calc.base?.length ? named(calc.base, all) : 'wages (Basic + DA)'}`;
  }
}

/** A code from a name: "House Rent Allowance" → "HOUSE_RENT_ALLOWANCE", kept unique. */
export function codeFromName(name: string, taken: string[]): string {
  let base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  if (!/^[A-Z]/.test(base)) base = `C_${base}`.slice(0, 20);
  if (base === '' || base === 'C_') base = 'COMPONENT';
  if (['CTC', 'CTC_ANNUAL', 'GROSS', 'WAGES'].includes(base)) base = `${base}_X`;
  let code = base;
  for (let i = 2; taken.includes(code); i++) code = `${base}_${i}`;
  return code;
}

/** Names a component can be a share of: CTC and every other component. */
export const shareTargets = (
  all: SalaryComponentDto[],
  self: string | null,
): Array<{ code: string; name: string }> => [
  { code: 'CTC', name: 'CTC' },
  ...all.filter((c) => c.code !== self).map((c) => ({ code: c.code, name: c.name })),
];

/** What else breaks if a component goes: the components that refer to it. */
export function dependents(code: string, all: SalaryComponentDto[]): string[] {
  const refers = (c: SalaryComponentDto): boolean => {
    const calc = c.calc;
    if (calc.type === 'PERCENT_OF') return calc.of.includes(code);
    if (calc.type === 'STATUTORY') return !!calc.base?.includes(code);
    if (calc.type === 'FORMULA') return new RegExp(`\\b${code}\\b`).test(calc.expr);
    return false;
  };
  return all
    .filter(
      (c) =>
        c.code !== code &&
        (refers(c) || (c.condition ? new RegExp(`\\b${code}\\b`).test(c.condition) : false)),
    )
    .map((c) => c.name);
}

/** "₹3,00,000" typed with commas or a trailing "L" → rupees; null when it is not a number. */
export function parseCtc(text: string): number | null {
  const t = text
    .trim()
    .replace(/[₹,\s]/g, '')
    .toUpperCase();
  if (t === '') return null;
  const m = /^(\d+(?:\.\d+)?)(L|LAKH|LAKHS|CR|K)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  const mult = m[2]?.startsWith('L')
    ? 1_00_000
    : m[2] === 'CR'
      ? 1_00_00_000
      : m[2] === 'K'
        ? 1000
        : 1;
  return Math.round(n * mult);
}

/** "6h 30m", "45m", "2h", "0h". */
export const hm = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0h';
};

/** Hours as typed ("2.5", "2:30") to minutes; null when it is not a number. */
export function parseHours(text: string): number | null {
  const t = text.trim();
  if (t === '') return 0;
  const colon = /^(\d+):([0-5]\d)$/.exec(t);
  if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 24 * 31 ? Math.round(n * 60) : null;
}
