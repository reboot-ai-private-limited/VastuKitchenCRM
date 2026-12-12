/**
 * Shapes the pure HR engine works on. Kept free of Mongo, Express and the app so the folder can
 * move into its own package unchanged (docs/adr/0013-hr-module.md).
 *
 * Money: amounts that leave the engine are integer PAISE. Formulas are written and evaluated in
 * RUPEES, because that is how people think ("min(BASIC, 15000)").
 */

export type Paise = number;

export const COMPONENT_KINDS = ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

export const STATUTORY_HANDLERS = ['EPF', 'EPF_EMPLOYER', 'ESI', 'ESI_EMPLOYER', 'PTAX', 'LWF', 'LWF_EMPLOYER'] as const;
export type StatutoryHandler = (typeof STATUTORY_HANDLERS)[number];

export type ComponentCalc =
  /** A set amount. `per` says whether `amount` (rupees) is a month's or a year's. */
  | { type: 'FIXED'; amount: number; per: 'MONTH' | 'YEAR' }
  /** `percent` of the sum of other components or variables, e.g. 30% of CTC, 12% of BASIC+FDA. */
  | { type: 'PERCENT_OF'; percent: number; of: string[] }
  /** A free formula in rupees per month: see formula.ts. */
  | { type: 'FORMULA'; expr: string }
  /** "The rest of the CTC". At most one per structure. */
  | { type: 'BALANCE' }
  /** Worked out by the country pack. `base` names the components it is a share of (EPF). */
  | { type: 'STATUTORY'; handler: StatutoryHandler; base?: string[] | undefined };

export type Rounding = 'NEAREST_RUPEE' | 'UP_RUPEE' | 'DOWN_RUPEE' | 'PAISE';

export interface ComponentDef {
  /** Upper-case code formulas refer to: BASIC, HRA, EPF. */
  code: string;
  name: string;
  kind: ComponentKind;
  calc: ComponentCalc;
  /**
   * Whether the amount is part of CTC. Defaults: earnings and employer contributions yes,
   * employee deductions no (they come out of gross, which is already in CTC).
   */
  inCtc?: boolean | undefined;
  /** Counts as "wages" under the Code on Wages (Basic, DA, retaining allowance). */
  countsAsWages?: boolean | undefined;
  /** Reduced for loss-of-pay days in payroll. Defaults to true for earnings. */
  prorated?: boolean | undefined;
  /** Formula; the component is 0 when it evaluates to 0/false. */
  condition?: string | undefined;
  rounding?: Rounding | undefined;
  /** Round to the nearest ₹1, ₹5, ₹10, ₹100 (or 0.01 = paise); wins over `rounding`. */
  roundTo?: 1 | 5 | 10 | 100 | 0.01 | undefined;
}

export interface PtSlab {
  /** Monthly gross from (rupees, inclusive). */
  from: number;
  /** Up to (inclusive); null = and above. */
  to: number | null;
  /** Amount a month (rupees). */
  amount: number;
}

export interface PtStateRule {
  slabs: PtSlab[];
  /** Month (1–12) → amount replacing the slab amount for the top slab, e.g. Maharashtra Feb ₹300. */
  monthOverrides?: Record<number, { fromGross: number; amount: number }> | undefined;
}

/** India statutory values. Data, not code: each org edits them and they change by date. */
export interface IndiaStatutoryConfig {
  epf: {
    employeeRate: number; // 0.12
    employerRate: number; // 0.12 (3.67% EPF + 8.33% EPS)
    epsRate: number; // 0.0833, shown in the trace
    wageCeiling: number; // rupees a month
    /** Cap the base at the ceiling (common) or pay on the full base. */
    capAtCeiling: boolean;
  };
  esi: {
    employeeRate: number; // 0.0075
    employerRate: number; // 0.0325
    wageCeiling: number; // 21000
  };
  /** State code (e.g. "WB", "MH") → slabs. `DEFAULT` is used when the state has no entry. */
  pt: Record<string, PtStateRule>;
  /** Code on Wages: wages must be at least this share of total pay, or the shortfall is added back. */
  minWageShare: number; // 0.5
  /** Labour Welfare Fund by state: fixed amounts, charged only in the listed months. */
  lwf?: Record<string, { employee: number; employer: number; months: number[] }> | undefined;
  /** Most gratuity paid to one person (rupees); missing = ₹20 lakh. */
  gratuityCap?: number | undefined;
}

export interface StructureInput {
  /** Annual CTC in rupees. */
  ctcAnnual: number;
  components: ComponentDef[];
  statutory: IndiaStatutoryConfig;
  context?: {
    /** Work state for professional tax. */
    state?: string | undefined;
    /** 1–12; selects month-specific PT. */
    month?: number | undefined;
    /**
     * Force ESI on or off. Payroll passes this for the contribution-period rule (covered at the
     * start of Apr–Sep / Oct–Mar stays covered to its end); a preview leaves it out.
     */
    esiCovered?: boolean | undefined;
  };
}

export interface ComputedLine {
  code: string;
  name: string;
  kind: ComponentKind;
  inCtc: boolean;
  monthly: Paise;
  annual: Paise;
  /** Plain words: how this number was reached. */
  explain: string;
}

export interface StructureWarning {
  code: 'WAGES_BELOW_SHARE' | 'NO_BALANCE' | 'CTC_MISMATCH';
  message: string;
}

export interface StructureResult {
  lines: ComputedLine[];
  monthly: { ctc: Paise; gross: Paise; deductions: Paise; employer: Paise; net: Paise; wages: Paise };
  annual: { ctc: Paise; gross: Paise; deductions: Paise; employer: Paise; net: Paise };
  warnings: StructureWarning[];
}
