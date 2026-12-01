/**
 * Income tax on salary under the new regime (the default since FY 2023-24), and the TDS to take
 * each month so the year's tax is spread over the months left.
 *
 * All rates are data (an HR setting), because the Finance Act changes them. Defaults: FY 2025-26
 * onwards — slabs 0–4L nil, 4–8L 5%, 8–12L 10%, 12–16L 15%, 16–20L 20%, 20–24L 25%, above 30%;
 * standard deduction ₹75,000; rebate so that taxable income up to ₹12 lakh pays nothing, with
 * marginal relief just above; 4% health and education cess.
 */

export interface TaxSlab {
  /** Rupees a year, inclusive lower end. */
  from: number;
  /** Rate 0–1. */
  rate: number;
}

export interface IncomeTaxConfig {
  slabs: TaxSlab[];
  standardDeduction: number;
  /** Taxable income up to this pays no tax (section 87A rebate). */
  rebateLimit: number;
  cess: number;
}

export const INCOME_TAX_DEFAULTS: IncomeTaxConfig = {
  slabs: [
    { from: 0, rate: 0 },
    { from: 400_000, rate: 0.05 },
    { from: 800_000, rate: 0.1 },
    { from: 1_200_000, rate: 0.15 },
    { from: 1_600_000, rate: 0.2 },
    { from: 2_000_000, rate: 0.25 },
    { from: 2_400_000, rate: 0.3 },
  ],
  standardDeduction: 75_000,
  rebateLimit: 1_200_000,
  cess: 0.04,
};

function slabTax(taxable: number, slabs: TaxSlab[]): number {
  const sorted = [...slabs].sort((a, b) => a.from - b.from);
  let tax = 0;
  for (let i = 0; i < sorted.length; i++) {
    const lo = sorted[i]!.from;
    const hi = sorted[i + 1]?.from ?? Infinity;
    if (taxable > lo) tax += (Math.min(taxable, hi) - lo) * sorted[i]!.rate;
  }
  return tax;
}

/** A year's tax (rupees, rounded to the rupee) on salary income, and how it was reached. */
export function annualTax(grossSalary: number, cfg: IncomeTaxConfig): { taxable: number; tax: number; explain: string } {
  const taxable = Math.max(0, grossSalary - cfg.standardDeduction);
  let tax = slabTax(taxable, cfg.slabs);
  let note = '';
  if (taxable <= cfg.rebateLimit) {
    tax = 0;
    note = `taxable ₹${Math.round(taxable).toLocaleString('en-IN')} is within the ₹${cfg.rebateLimit.toLocaleString('en-IN')} rebate`;
  } else {
    // Marginal relief: the tax may not exceed the income above the rebate limit.
    const relief = Math.max(0, tax - (taxable - cfg.rebateLimit));
    if (relief > 0) {
      tax -= relief;
      note = 'marginal relief applied';
    }
  }
  const total = Math.round(tax * (1 + cfg.cess));
  const explain = `Projected salary ₹${Math.round(grossSalary).toLocaleString('en-IN')} − standard deduction ₹${cfg.standardDeduction.toLocaleString('en-IN')} = taxable ₹${Math.round(taxable).toLocaleString('en-IN')}; tax ₹${total.toLocaleString('en-IN')} with ${cfg.cess * 100}% cess${note ? ` (${note})` : ''}`;
  return { taxable, tax: total, explain };
}

/** The financial year (April–March) of a `YYYY-MM` month: its first month and how many months are left including this one. */
export function financialYear(month: string): { label: string; firstMonth: string; monthsLeft: number } {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return { label: `${start}-${String(start + 1).slice(2)}`, firstMonth: `${start}-04`, monthsLeft: m >= 4 ? 12 - (m - 4) : 4 - m };
}

/**
 * This month's TDS: (the year's projected tax − TDS already taken) ÷ months left.
 * Projection = salary already paid this year + this month + the full monthly salary for the months after.
 */
export function monthlyTds(input: {
  month: string;
  paidSoFar: number;
  tdsSoFar: number;
  thisMonthGross: number;
  monthlyGross: number;
  cfg: IncomeTaxConfig;
  /** The last pay of the year (a final settlement): no months after, the rest of the tax now. */
  final?: boolean | undefined;
}): { tds: number; projected: number; annual: number; explain: string } {
  const fy = financialYear(input.month);
  const left = input.final ? 1 : fy.monthsLeft;
  const projected = input.paidSoFar + input.thisMonthGross + (input.final ? 0 : input.monthlyGross * (fy.monthsLeft - 1));
  const year = annualTax(projected, input.cfg);
  const tds = Math.max(0, Math.round((year.tax - input.tdsSoFar) / left));
  return {
    tds,
    projected,
    annual: year.tax,
    explain: `${year.explain}. FY ${fy.label}: ₹${year.tax.toLocaleString('en-IN')} − ₹${Math.round(input.tdsSoFar).toLocaleString('en-IN')} already taken, over ${left} month${left === 1 ? '' : 's'}`,
  };
}
