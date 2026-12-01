import type { IndiaStatutoryConfig, PtStateRule, StatutoryHandler } from '../../types.js';

/**
 * India statutory pack. Every rate and ceiling here is a DEFAULT an org can change in HR
 * Settings, and payroll stores which values it used. Never read these constants directly from
 * payroll code — read the org's dated policy.
 *
 * EPF wage ceiling: ₹15,000 per the EPF Scheme. Reports in 2026 mention a raise to ₹25,000;
 * keep it configurable and confirm against the official notification before changing the default.
 */
export const INDIA_STATUTORY_DEFAULTS: IndiaStatutoryConfig = {
  epf: { employeeRate: 0.12, employerRate: 0.12, epsRate: 0.0833, wageCeiling: 15000, capAtCeiling: true },
  esi: { employeeRate: 0.0075, employerRate: 0.0325, wageCeiling: 21000 },
  pt: {
    DEFAULT: {
      slabs: [
        { from: 10000, to: 14999, amount: 110 },
        { from: 15000, to: 19999, amount: 130 },
        { from: 20000, to: null, amount: 150 },
      ],
    },
  },
  minWageShare: 0.5,
  // West Bengal: ₹3 from the employee and ₹15 from the employer, in June and December.
  lwf: { WB: { employee: 3, employer: 15, months: [6, 12] } },
};

/** Values a statutory handler can read. All rupees a month. */
export interface StatutoryInputs {
  base: number;
  gross: number;
  state?: string | undefined;
  month?: number | undefined;
  esiCovered?: boolean | undefined;
}

export interface StatutoryOutcome {
  /** Rupees a month, unrounded except where the law fixes the rounding (ESI rounds up). */
  amount: number;
  explain: string;
}

const inr = (n: number): string => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const pct = (r: number): string => `${+(r * 100).toFixed(4)}%`;

export function esiApplies(cfg: IndiaStatutoryConfig, gross: number, forced?: boolean | undefined): boolean {
  return forced ?? gross <= cfg.esi.wageCeiling;
}

export function professionalTax(rule: PtStateRule, gross: number, month?: number | undefined): number {
  const slab = rule.slabs.find((s) => gross >= s.from && (s.to === null || gross <= s.to));
  if (!slab) return 0;
  const override = month ? rule.monthOverrides?.[month] : undefined;
  if (override && gross >= override.fromGross) return override.amount;
  return slab.amount;
}

/** Validates slabs: ascending, contiguous, only the last open-ended. Returns what is wrong or null. */
export function checkPtSlabs(slabs: PtStateRule['slabs']): string | null {
  if (slabs.length === 0) return null;
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i]!;
    if (s.amount < 0) return `Slab ${i + 1}: the amount cannot be negative`;
    if (s.to !== null && s.to < s.from) return `Slab ${i + 1}: "to" is below "from"`;
    if (i < slabs.length - 1) {
      if (s.to === null) return `Slab ${i + 1}: only the last slab can have no upper end`;
      if (slabs[i + 1]!.from !== s.to + 1)
        return `Slab ${i + 2} must start at ₹${s.to + 1}, right after the slab before it`;
    }
  }
  return null;
}

export function runStatutory(
  handler: StatutoryHandler,
  cfg: IndiaStatutoryConfig,
  inp: StatutoryInputs,
): StatutoryOutcome {
  switch (handler) {
    case 'EPF':
    case 'EPF_EMPLOYER': {
      const rate = handler === 'EPF' ? cfg.epf.employeeRate : cfg.epf.employerRate;
      const capped = cfg.epf.capAtCeiling && inp.base > cfg.epf.wageCeiling;
      const base = capped ? cfg.epf.wageCeiling : inp.base;
      const split =
        handler === 'EPF_EMPLOYER'
          ? ` (EPS ${pct(cfg.epf.epsRate)} = ${inr(Math.round(base * cfg.epf.epsRate))}, rest to EPF)`
          : '';
      return {
        amount: base * rate,
        explain: `${pct(rate)} of ${inr(base)}${capped ? ` (capped at the ${inr(cfg.epf.wageCeiling)} ceiling)` : ''}${split}`,
      };
    }
    case 'ESI':
    case 'ESI_EMPLOYER': {
      if (!esiApplies(cfg, inp.gross, inp.esiCovered))
        return { amount: 0, explain: `Not covered: gross ${inr(inp.gross)} is above the ${inr(cfg.esi.wageCeiling)} ceiling` };
      const rate = handler === 'ESI' ? cfg.esi.employeeRate : cfg.esi.employerRate;
      // ESIC rounds contributions up to the next rupee.
      return { amount: Math.ceil(inp.gross * rate), explain: `${pct(rate)} of gross ${inr(inp.gross)}, rounded up` };
    }
    case 'LWF':
    case 'LWF_EMPLOYER': {
      const rule = inp.state ? cfg.lwf?.[inp.state] : undefined;
      if (!rule) return { amount: 0, explain: inp.state ? `No Labour Welfare Fund set for ${inp.state}` : 'No work state: no Labour Welfare Fund' };
      if (!inp.month || !rule.months.includes(inp.month)) return { amount: 0, explain: `Labour Welfare Fund is taken in months ${rule.months.join(', ')} only` };
      const amount = handler === 'LWF' ? rule.employee : rule.employer;
      return { amount, explain: `Labour Welfare Fund (${inp.state}), ${handler === 'LWF' ? 'employee' : 'employer'} share` };
    }
    case 'PTAX': {
      const rule = (inp.state && cfg.pt[inp.state]) || cfg.pt['DEFAULT'];
      if (!rule) return { amount: 0, explain: 'No professional tax for this state' };
      const amount = professionalTax(rule, inp.gross, inp.month);
      return {
        amount,
        explain: amount
          ? `Professional tax slab for gross ${inr(inp.gross)}${inp.state ? ` (${inp.state})` : ''}`
          : `Gross ${inr(inp.gross)} is below the first professional tax slab`,
      };
    }
  }
}
