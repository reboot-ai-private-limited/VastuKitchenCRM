/**
 * The pure HR engine: no database, no clock, no app imports (enforced in .dependency-cruiser.cjs).
 * See docs/adr/0013-hr-module.md for why, and for how it moves into its own package.
 */
export * from './types.js';
export { compileFormula, FormulaError, type CompiledFormula } from './formula.js';
export { computeStructure, validateStructure, StructureError, RESERVED_NAMES } from './structure.js';
export { STRUCTURE_PRESETS, type StructurePreset } from './presets.js';
export {
  INDIA_STATUTORY_DEFAULTS,
  checkPtSlabs,
  esiApplies,
  professionalTax,
} from './packs/in/statutory.js';
export {
  resolvePolicy,
  explainPolicy,
  type Explained,
  versionOn,
  samePayload,
  SCOPE_PRECEDENCE,
  type PolicyVersion,
  type PolicySubject,
  type Resolved,
  type ScopeLevel,
} from './policy.js';
export { applyOverrides } from './overrides.js';
export {
  buildLedger,
  DEFAULT_ATTENDANCE_RULES,
  isClock,
  resolveDay,
  summarize,
  type AttendanceRules,
  type DayInput,
  type LedgerDay,
  type LedgerStatus,
  type LedgerSummary,
} from './attendance.js';
export {
  balanceOf,
  dueAccruals,
  dueYearEnds,
  leaveDays,
  leaveYearOf,
  toHalf,
  type LeaveEntry,
  type LeaveTypeRules,
  type LedgerKind,
} from './leave.js';
export { dailyPay, prorateSalary, prorationFactor, type MonthDays, type PayslipLine, type PayslipTotals, type ProrationBasis } from './payslip.js';
export { gratuity, noticeShortfall, serviceLength, type GratuityResult } from './exit.js';
export { annualTax, financialYear, INCOME_TAX_DEFAULTS, monthlyTds, type IncomeTaxConfig, type TaxSlab } from './incomeTax.js';
export {
  effectiveRules,
  serviceYears,
  type EffectiveLeaveRules,
  type EntitlementOverride,
  type EntitlementPayload,
  type RulesOn,
} from './leave.js';
export { applyDayOverrides, clockMinutes, type DayOverride, type PayDay } from './dayOverrides.js';
export {
  DEFAULT_OVERTIME_POLICY,
  countingFor,
  countWords,
  dayOvertime,
  hoursText,
  NO_MINUTES,
  OVERTIME_KINDS,
  overtimePay,
  summarizeOvertime,
  splitCarry,
  outstandingDue,
  payFromDue,
  NO_MONEY,
  type OvertimeMoney,
  totalMinutes,
  type MinutesByKind,
  roundOvertime,
  type OvertimeCounting,
  type OvertimeDayInput,
  type OvertimeKind,
  type OvertimePolicy,
  multipliersOf,
  ratePerHourFor,
  overtimeEligibility,
  type PersonOvertime,
  type StoredOvertimeRule,
} from './overtime.js';
