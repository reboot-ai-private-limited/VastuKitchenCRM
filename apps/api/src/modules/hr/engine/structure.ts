import { compileFormula, FormulaError, type CompiledFormula } from './formula.js';
import { runStatutory } from './packs/in/statutory.js';
import type {
  ComponentDef,
  ComputedLine,
  Rounding,
  StructureInput,
  StructureResult,
  StructureWarning,
} from './types.js';

/**
 * Salary structure: from an annual CTC and a list of components to a monthly and annual
 * breakdown, each line with a plain-words explanation.
 *
 * Order does not matter: components are worked out in dependency order (a topological sort),
 * so "HRA = 66.36% of BASIC" may be listed above BASIC. A cycle is rejected with its path.
 *
 * "The rest of the CTC" (BALANCE) and employer contributions inside CTC depend on each other
 * (ESI employer is a share of gross, gross includes the balance), so the structure is solved by
 * repeating the pass until the balance stops moving. It converges in a few rounds because each
 * contribution is a small share of what it depends on.
 */

export class StructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StructureError';
  }
}

/** Names every formula may use besides component codes. All rupees a month except CTC_ANNUAL. */
export const RESERVED_NAMES = ['CTC', 'CTC_ANNUAL', 'GROSS', 'WAGES'] as const;
const CODE_RE = /^[A-Z][A-Z0-9_]{0,23}$/;

export interface Prepared {
  def: ComponentDef;
  inCtc: boolean;
  formula: CompiledFormula | undefined;
  condition: CompiledFormula | undefined;
  deps: string[];
}

function defaultInCtc(def: ComponentDef): boolean {
  return def.inCtc ?? def.kind !== 'DEDUCTION';
}

function compile(code: string, what: string, expr: string): CompiledFormula {
  try {
    return compileFormula(expr);
  } catch (e) {
    if (e instanceof FormulaError) throw new StructureError(`${code}: ${what}: ${e.message}`);
    throw e;
  }
}

/** Codes checked, formulas compiled, and the order to work them out in (for payslips too). */
export function prepare(components: ComponentDef[]): { prepared: Map<string, Prepared>; order: string[] } {
  const prepared = new Map<string, Prepared>();
  const earnings = components.filter((c) => c.kind === 'EARNING').map((c) => c.code);
  const wageCodes = components.filter((c) => c.kind === 'EARNING' && c.countsAsWages).map((c) => c.code);

  let balances = 0;
  for (const def of components) {
    if (!CODE_RE.test(def.code))
      throw new StructureError(`"${def.code}": a code is capital letters, digits and _ (up to 24), starting with a letter`);
    if ((RESERVED_NAMES as readonly string[]).includes(def.code))
      throw new StructureError(`"${def.code}" is a reserved name; pick another code`);
    if (prepared.has(def.code)) throw new StructureError(`The code "${def.code}" is used twice`);

    const deps = new Set<string>();
    let formula: CompiledFormula | undefined;
    const calc = def.calc;
    switch (calc.type) {
      case 'FIXED':
        if (calc.amount < 0) throw new StructureError(`${def.code}: the amount cannot be negative`);
        break;
      case 'PERCENT_OF':
        if (calc.of.length === 0) throw new StructureError(`${def.code}: say what it is a percentage of`);
        if (calc.percent < 0) throw new StructureError(`${def.code}: the percentage cannot be negative`);
        calc.of.forEach((n) => deps.add(n));
        break;
      case 'FORMULA':
        formula = compile(def.code, 'formula', calc.expr);
        formula.names.forEach((n) => deps.add(n));
        break;
      case 'BALANCE':
        if (def.kind !== 'EARNING') throw new StructureError(`${def.code}: only an earning can take the rest of the CTC`);
        if (++balances > 1) throw new StructureError('Only one component can take "the rest of the CTC"');
        break;
      case 'STATUTORY':
        if (calc.handler === 'EPF' || calc.handler === 'EPF_EMPLOYER') (calc.base?.length ? calc.base : ['WAGES']).forEach((n) => deps.add(n));
        else deps.add('GROSS');
        break;
    }
    const condition = def.condition ? compile(def.code, 'condition', def.condition) : undefined;
    condition?.names.forEach((n) => deps.add(n));
    deps.delete('CTC');
    deps.delete('CTC_ANNUAL');
    if (deps.has(def.code)) throw new StructureError(`${def.code} refers to itself`);
    prepared.set(def.code, { def, inCtc: defaultInCtc(def), formula, condition, deps: [...deps] });
  }

  const graph = new Map<string, string[]>();
  for (const [code, p] of prepared) graph.set(code, p.deps);
  graph.set('GROSS', earnings);
  graph.set('WAGES', [...wageCodes, 'GROSS']);

  for (const [code, deps] of graph)
    for (const d of deps)
      if (!graph.has(d)) throw new StructureError(`${code} refers to "${d}", which is not a component`);

  // Depth-first topological sort that reports the cycle it finds.
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (n: string, path: string[]): void => {
    const s = state.get(n);
    if (s === 'done') return;
    if (s === 'visiting') {
      const cycle = [...path.slice(path.indexOf(n)), n];
      const hint = cycle.includes('GROSS') ? ' (an earning cannot depend on GROSS, which is the sum of the earnings)' : '';
      throw new StructureError(`Circular formula: ${cycle.join(' → ')}${hint}`);
    }
    state.set(n, 'visiting');
    for (const d of graph.get(n)!) visit(d, [...path, n]);
    state.set(n, 'done');
    order.push(n);
  };
  for (const n of graph.keys()) visit(n, []);
  return { prepared, order };
}

/** Checks a structure without a CTC: codes, references, formulas and cycles. Throws StructureError. */
export function validateStructure(components: ComponentDef[]): void {
  prepare(components);
}

export function round(rupees: number, rule: Rounding | undefined, roundTo?: number | undefined): number {
  if (roundTo !== undefined) return Math.round(Math.round(rupees / roundTo + 1e-9) * roundTo * 100) / 100;
  switch (rule ?? 'NEAREST_RUPEE') {
    case 'NEAREST_RUPEE':
      return Math.round(rupees);
    case 'UP_RUPEE':
      return Math.ceil(rupees - 1e-9);
    case 'DOWN_RUPEE':
      return Math.floor(rupees + 1e-9);
    case 'PAISE':
      return Math.round(rupees * 100) / 100;
  }
}

const toPaise = (rupees: number): number => Math.round(rupees * 100);
const inr = (n: number): string => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtPct = (p: number): string => `${+p.toFixed(4)}%`;

const MAX_ROUNDS = 60;

export function computeStructure(input: StructureInput): StructureResult {
  if (!(input.ctcAnnual >= 0)) throw new StructureError('The CTC must be zero or more');
  const { prepared, order } = prepare(input.components);
  const ctcM = Math.round((input.ctcAnnual / 12) * 100) / 100;
  const balanceCode = input.components.find((c) => c.calc.type === 'BALANCE')?.code;
  const ctx = input.context ?? {};
  const share = input.statutory.minWageShare;

  let guess = 0;
  let values: Record<string, number> = {};
  let explain: Record<string, string> = {};
  let wagesAddBack = 0;

  for (let roundNo = 0; ; roundNo++) {
    values = { CTC: ctcM, CTC_ANNUAL: input.ctcAnnual };
    explain = {};
    wagesAddBack = 0;
    for (const code of order) {
      if (code === 'GROSS') {
        values.GROSS = input.components.filter((c) => c.kind === 'EARNING').reduce((s, c) => s + values[c.code]!, 0);
        continue;
      }
      if (code === 'WAGES') {
        const wages = input.components
          .filter((c) => c.kind === 'EARNING' && c.countsAsWages)
          .reduce((s, c) => s + values[c.code]!, 0);
        const floor = values.GROSS! * share;
        wagesAddBack = wages < floor ? floor - wages : 0;
        values.WAGES = wages + wagesAddBack;
        continue;
      }
      const p = prepared.get(code)!;
      const def = p.def;
      if (p.condition && !p.condition.evaluate(values)) {
        values[code] = 0;
        explain[code] = `0: condition "${def.condition}" is not met`;
        continue;
      }
      let raw: number;
      let why: string;
      const calc = def.calc;
      switch (calc.type) {
        case 'FIXED':
          raw = calc.per === 'YEAR' ? calc.amount / 12 : calc.amount;
          why = calc.per === 'YEAR' ? `Fixed ${inr(calc.amount)} a year ÷ 12` : `Fixed ${inr(calc.amount)} a month`;
          break;
        case 'PERCENT_OF': {
          const base = calc.of.reduce((s, n) => s + values[n]!, 0);
          raw = (base * calc.percent) / 100;
          why = `${fmtPct(calc.percent)} of ${calc.of.join(' + ')} (${inr(base)})`;
          break;
        }
        case 'FORMULA':
          raw = p.formula!.evaluate(values);
          why = `Formula: ${calc.expr}`;
          break;
        case 'BALANCE':
          raw = guess;
          why = 'The rest of the CTC';
          break;
        case 'STATUTORY': {
          const base = (calc.base?.length ? calc.base : ['WAGES']).reduce((s, n) => s + (values[n] ?? 0), 0);
          const out = runStatutory(calc.handler, input.statutory, {
            base,
            gross: values.GROSS ?? 0,
            state: ctx.state,
            month: ctx.month,
            esiCovered: ctx.esiCovered,
          });
          raw = out.amount;
          why = out.explain;
          break;
        }
      }
      const v = calc.type === 'BALANCE' ? Math.round(raw * 100) / 100 : round(raw, def.rounding, def.roundTo);
      values[code] = Math.max(0, v);
      explain[code] = why;
    }

    if (!balanceCode) break;
    const others = [...prepared.values()]
      .filter((p) => p.inCtc && p.def.code !== balanceCode)
      .reduce((s, p) => s + values[p.def.code]!, 0);
    const next = Math.round((ctcM - others) * 100) / 100;
    if (next < 0)
      throw new StructureError(
        `The other parts add up to ${inr(others)} a month, more than the CTC of ${inr(ctcM)} by ${inr(-next)}`,
      );
    if (Math.abs(next - guess) < 0.005) break;
    if (roundNo >= MAX_ROUNDS)
      throw new StructureError('The structure does not settle on one answer; check the formulas that use GROSS');
    guess = next;
  }

  const lines: ComputedLine[] = input.components.map((def) => {
    const monthly = toPaise(values[def.code]!);
    return {
      code: def.code,
      name: def.name,
      kind: def.kind,
      inCtc: defaultInCtc(def),
      monthly,
      annual: monthly * 12,
      explain: explain[def.code]!,
    };
  });

  const sum = (pred: (l: ComputedLine) => boolean, key: 'monthly' | 'annual'): number =>
    lines.filter(pred).reduce((s, l) => s + l[key], 0);
  const isEarning = (l: ComputedLine): boolean => l.kind === 'EARNING';
  const isDeduction = (l: ComputedLine): boolean => l.kind === 'DEDUCTION';
  const isEmployer = (l: ComputedLine): boolean => l.kind === 'EMPLOYER_CONTRIBUTION';
  const inCtc = (l: ComputedLine): boolean => l.inCtc;

  const warnings: StructureWarning[] = [];
  if (wagesAddBack > 0.005)
    warnings.push({
      code: 'WAGES_BELOW_SHARE',
      message: `Wages (Basic, DA and retaining allowance) are below ${share * 100}% of gross. ${inr(Math.round(wagesAddBack * 100) / 100)} a month is added back for EPF and gratuity under the Code on Wages.`,
    });
  const ctcMonthly = sum(inCtc, 'monthly');
  if (!balanceCode) {
    warnings.push({ code: 'NO_BALANCE', message: 'No component takes "the rest of the CTC", so the parts may not add up to the CTC.' });
    if (Math.abs(ctcMonthly - toPaise(ctcM)) > 100)
      warnings.push({
        code: 'CTC_MISMATCH',
        message: `The parts add up to ${inr(ctcMonthly / 100)} a month, not the CTC of ${inr(ctcM)}.`,
      });
  }

  const gross = sum(isEarning, 'monthly');
  const deductions = sum(isDeduction, 'monthly');
  return {
    lines,
    monthly: {
      ctc: ctcMonthly,
      gross,
      deductions,
      employer: sum(isEmployer, 'monthly'),
      net: gross - deductions,
      wages: toPaise(values.WAGES ?? 0),
    },
    annual: {
      ctc: sum(inCtc, 'annual'),
      gross: sum(isEarning, 'annual'),
      deductions: sum(isDeduction, 'annual'),
      employer: sum(isEmployer, 'annual'),
      net: sum(isEarning, 'annual') - sum(isDeduction, 'annual'),
    },
    warnings,
  };
}
