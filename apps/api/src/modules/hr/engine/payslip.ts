import { runStatutory } from './packs/in/statutory.js';
import { prepare, round } from './structure.js';
import type { ComponentDef, ComponentKind, IndiaStatutoryConfig } from './types.js';

/**
 * A month's pay from a person's salary (frozen at full-month values) and their days.
 *
 * Earnings marked "prorated" (all earnings, unless a component says otherwise) are scaled by the
 * share of the month paid. Everything that depends on them — EPF on Basic, ESI and professional
 * tax on gross, percentages and formulas — is worked out again on the scaled amounts, so a short
 * month pays the right statutory amounts rather than a scaled copy of the full ones.
 */

export type ProrationBasis = 'CALENDAR_DAYS' | 'WORKING_DAYS' | 'FIXED_30' | 'FIXED_26';

export interface MonthDays {
  /** Days in the month. */
  days: number;
  workingDays: number;
  /** Working days lost to loss of pay (absent, half days, unpaid leave). */
  lopDays: number;
}

/** The share of the month paid, 0–1, and how it was reached. */
export function prorationFactor(basis: ProrationBasis, m: MonthDays): { factor: number; explain: string } {
  if (m.lopDays <= 0) return { factor: 1, explain: 'Full month' };
  const base = basis === 'CALENDAR_DAYS' ? m.days : basis === 'WORKING_DAYS' ? m.workingDays : basis === 'FIXED_30' ? 30 : 26;
  if (base <= 0) return { factor: 0, explain: 'No working days' };
  const factor = Math.max(0, Math.min(1, (base - m.lopDays) / base));
  const d = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return { factor, explain: `${d(base - m.lopDays)} of ${d(base)} days paid (${d(m.lopDays)} loss of pay)` };
}

export interface PayslipLine {
  code: string;
  name: string;
  kind: ComponentKind;
  /** The full month's amount (paise), before loss of pay. */
  full: number;
  /** What is paid or taken this month (paise). */
  amount: number;
  explain: string;
}

export interface PayslipTotals {
  gross: number;
  deductions: number;
  employer: number;
  net: number;
}

export interface ProrateInput {
  components: ComponentDef[];
  /** Full-month amounts in PAISE by code (the person's frozen salary). */
  full: Readonly<Record<string, number>>;
  statutory: IndiaStatutoryConfig;
  factor: number;
  factorExplain: string;
  context?: { state?: string | undefined; month?: number | undefined; esiCovered?: boolean | undefined };
}

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function prorateSalary(input: ProrateInput): { lines: PayslipLine[]; totals: PayslipTotals } {
  const { prepared, order } = prepare(input.components);
  const share = input.statutory.minWageShare;
  const values: Record<string, number> = {};
  const ctcFull = input.components.filter((c) => c.kind !== 'DEDUCTION').reduce((s, c) => s + (input.full[c.code] ?? 0), 0) / 100;
  values.CTC = ctcFull;
  values.CTC_ANNUAL = ctcFull * 12;
  const explain: Record<string, string> = {};
  const ctx = input.context ?? {};

  for (const code of order) {
    if (code === 'GROSS') {
      values.GROSS = input.components.filter((c) => c.kind === 'EARNING').reduce((s, c) => s + values[c.code]!, 0);
      continue;
    }
    if (code === 'WAGES') {
      const wages = input.components.filter((c) => c.kind === 'EARNING' && c.countsAsWages).reduce((s, c) => s + values[c.code]!, 0);
      values.WAGES = Math.max(wages, values.GROSS! * share);
      continue;
    }
    const p = prepared.get(code)!;
    const def = p.def;
    const fullRupees = (input.full[code] ?? 0) / 100;
    if (def.kind === 'EARNING') {
      const scaled = def.prorated !== false && input.factor < 1;
      values[code] = scaled ? round(fullRupees * input.factor, def.rounding, def.roundTo) : fullRupees;
      explain[code] = scaled ? `${inr(fullRupees * 100)} × ${input.factorExplain}` : 'Full amount';
      continue;
    }
    if (p.condition && !p.condition.evaluate(values)) {
      values[code] = 0;
      explain[code] = `0: condition "${def.condition}" is not met`;
      continue;
    }
    const calc = def.calc;
    let raw: number;
    switch (calc.type) {
      case 'FIXED':
        raw = def.prorated === true ? fullRupees * input.factor : fullRupees;
        explain[code] = def.prorated === true ? `${inr(fullRupees * 100)} × ${input.factorExplain}` : 'Fixed';
        break;
      case 'PERCENT_OF': {
        const base = calc.of.reduce((s, n) => s + values[n]!, 0);
        raw = (base * calc.percent) / 100;
        explain[code] = `${+calc.percent.toFixed(4)}% of ${calc.of.join(' + ')} (${inr(base * 100)})`;
        break;
      }
      case 'FORMULA':
        raw = p.formula!.evaluate(values);
        explain[code] = `Formula: ${calc.expr}`;
        break;
      case 'BALANCE':
        raw = fullRupees;
        explain[code] = 'Full amount';
        break;
      case 'STATUTORY': {
        const base = (calc.base?.length ? calc.base : ['WAGES']).reduce((s, n) => s + (values[n] ?? 0), 0);
        const out = runStatutory(calc.handler, input.statutory, { base, gross: values.GROSS ?? 0, state: ctx.state, month: ctx.month, esiCovered: ctx.esiCovered });
        raw = out.amount;
        explain[code] = out.explain;
        break;
      }
    }
    values[code] = Math.max(0, round(raw, def.rounding, def.roundTo));
  }

  const toPaise = (r: number) => Math.round(r * 100);
  const lines: PayslipLine[] = input.components.map((c) => ({
    code: c.code,
    name: c.name,
    kind: c.kind,
    full: input.full[c.code] ?? 0,
    amount: toPaise(values[c.code] ?? 0),
    explain: explain[c.code] ?? '',
  }));
  const sum = (k: ComponentKind) => lines.filter((l) => l.kind === k).reduce((s, l) => s + l.amount, 0);
  const gross = sum('EARNING');
  const deductions = sum('DEDUCTION');
  return { lines, totals: { gross, deductions, employer: sum('EMPLOYER_CONTRIBUTION'), net: gross - deductions } };
}

/** Days a person is paid for when paid by the day: working days present or on paid leave, plus paid off days. */
export function dailyPay(rate: number, paidDays: number): number {
  return Math.round(rate * paidDays * 100);
}
