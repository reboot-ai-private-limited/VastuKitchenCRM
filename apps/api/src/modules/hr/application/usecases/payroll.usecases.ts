import { scheduledCutoff } from '../../domain/loginCutoff.js';
import { randomUUID } from 'node:crypto';
import type { LedgerDayDto, LedgerMonthDto, LedgerSummaryDto, MyPayslipsDto, OvertimeDecisionResultDto, OvertimeHistoryDto, OvertimeMonthDto, OvertimePayoutDto, OvertimeSheetDto, PayrollRunDetailDto, PayrollRunDto, PayslipDto, SetPayslipDaysBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import {
  applyDayOverrides,
  applyOverrides,
  dailyPay,
  esiApplies,
  financialYear,
  gratuity,
  hoursText,
  monthlyTds,
  countingFor,
  countWords,
  multipliersOf,
  ratePerHourFor,
  NO_MINUTES,
  overtimePay,
  summarize,
  totalMinutes,
  splitCarry,
  overtimeEligibility,
  outstandingDue,
  payFromDue,
  noticeShortfall,
  prorateSalary,
  prorationFactor,
  StructureError,
  type ComponentDef,
  type IncomeTaxConfig,
  type IndiaStatutoryConfig,
  type MinutesByKind,
  type OvertimePolicy,
  type PayDay,
  type PayslipLine,
  type ProrationBasis,
} from '../../engine/index.js';
import type {
  EmployeeProfile,
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  LeaveLedgerRepositoryPort,
  LoanRepositoryPort,
  OvertimeDecisionRepositoryPort,
  PayrollLockPort,
  PayrollRepositoryPort,
  PayrollRun,
  PayrollStatus,
  Payslip,
  PayslipAdjustment,
  PayslipDayOverride,
  PayslipDayRow,
  ExpenseClaim,
  PayrollExpensesPort,
  PayslipMailHooks,
  PayslipOvertime,
  PeopleNamesPort,
  SalaryRevision,
  SalaryRevisionRepositoryPort,
  SalaryTemplateRepositoryPort,
  SettlementHooks,
  StaffDirectoryPort,
  StaffRecord,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';
import type { HrPolicyReader } from './hrSettings.usecases.js';
import { revisionOn } from './salaryStructure.usecases.js';

/**
 * Payroll runs (ADR-0013, Phase 4): DRAFT → FINALIZED → PAID, one per month. A run is a frozen
 * snapshot: each payslip keeps its days, its salary lines, adjustments and statutory figures, so
 * later changes to attendance, leave or rules never move a finalized month. Corrections after
 * finalizing are back pay (arrears) in a later month, or a reopen by an Admin with a reason.
 */

export interface LedgerSource {
  forMonth(month: string): Promise<LedgerMonthDto>;
  /** One person's days (for a settlement cut at the last working day). */
  personDays(userId: string, month: string): Promise<LedgerDayDto[]>;
  /** Everyone tracked, day by day (overtime comes from the punches). */
  daysOfMonth(month: string): Promise<Map<string, LedgerDayDto[]>>;
  overtimeSheet(month: string): Promise<OvertimeSheetDto>;
  overtimeOf(viewer: { id: string; canViewAll: boolean }, userId: string, month: string): Promise<OvertimeMonthDto>;
}

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const daysInMonth = (month: string) => Number(lastDay(month).slice(8));
const nextMonth = (m: string) => (m.endsWith('-12') ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`);
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const done = (status: PayrollStatus) => status === 'FINALIZED' || status === 'PAID';
/** A payslip's own standing: its status, else its run's (payslips made before they were finalized one by one). */
const slipStatus = (p: Pick<Payslip, 'status'>, run: Pick<PayrollRun, 'status'>): PayrollStatus => p.status ?? run.status;
const slipFinal = (p: Pick<Payslip, 'status'>, run: Pick<PayrollRun, 'status'>): boolean => done(slipStatus(p, run));

/**
 * Whether attendance, leave and the like are frozen. For one person: their payslip of the month is
 * finalized. For the month as a whole (holidays, rules): anyone's is.
 */
export async function payrollLocked(repo: Pick<PayrollRepositoryPort, 'findRunByMonth' | 'payslips'>, month: string, userId?: string): Promise<boolean> {
  const run = await repo.findRunByMonth(month);
  if (!run) return false;
  if (done(run.status)) return true;
  const slips = await repo.payslips(run.id);
  return slips.some((p) => (!userId || p.userId === userId) && slipFinal(p, run));
}

type Computed = Omit<Payslip, 'id' | 'runId'>;

export class PayrollUseCases implements PayrollLockPort {
  constructor(
    private readonly repo: PayrollRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly revisions: SalaryRevisionRepositoryPort,
    private readonly templates: SalaryTemplateRepositoryPort,
    private readonly ledger: LedgerSource,
    private readonly policies: HrPolicyReader,
    private readonly leaveLedger: LeaveLedgerRepositoryPort,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    /** The letterhead on payslips. */
    private readonly company: () => Promise<{ name: string; address: string } | null> = async () => null,
    private readonly settlement: SettlementHooks | null = null,
    private readonly loans: LoanRepositoryPort | null = null,
    /** HR's overtime choices per person and month; without it only the draft payslip holds a choice. */
    private readonly decisions: OvertimeDecisionRepositoryPort | null = null,
    private readonly mail: PayslipMailHooks | null = null,
    private readonly expenses: PayrollExpensesPort | null = null,
  ) {}

  /**
   * A claim was approved, paid or moved: put the person's draft payslips in step, without working
   * their days out again.
   */
  async syncExpenses(userId: string): Promise<void> {
    if (!this.expenses) return;
    const waiting = (await this.expenses.waitingForSalary(userId)).map(expenseLine);
    for (const run of (await this.repo.listRuns()).filter((r) => r.status === 'DRAFT')) {
      const slip = (await this.repo.payslips(run.id)).find((p) => p.userId === userId);
      if (!slip || slipFinal(slip, run)) continue;
      const others = slip.adjustments.filter((a) => a.source?.type !== 'EXPENSE');
      await this.repo.savePayslip(applyTds(applyOvertime({ ...slip, adjustments: [...others, ...waiting] })));
      await this.refreshTotals(run);
    }
  }

  private today() {
    return this.clock.dateOf(this.clock.now());
  }

  async isLocked(month: string, userId?: string): Promise<boolean> {
    return payrollLocked(this.repo, month, userId);
  }

  // ---- computing ----

  /** Full-month salary lines of a revision, and the components they come from. */
  private async salaryOf(rev: SalaryRevision): Promise<{ components: ComponentDef[]; full: Record<string, number> } | null> {
    let components = rev.components;
    if (!components) {
      const t = await this.templates.find(rev.templateId);
      if (!t) return null;
      try {
        components = applyOverrides(t.components, rev.overrides);
      } catch {
        return null;
      }
    }
    return { components, full: Object.fromEntries(rev.breakdown.lines.map((l) => [l.code, l.monthly])) };
  }

  private async computeOne(
    person: StaffRecord,
    month: string,
    summary: LedgerSummaryDto | undefined,
    profile: EmployeeProfile | null,
    revs: SalaryRevision[],
    earlier: Payslip[],
    /** Settlement: the person's days, cut at their last working day. */
    cutoff?: { lastWorkingDay: string; days: LedgerDayDto[] },
    /** Their days, and HR's edits of them on the draft being worked out again. */
    dayIn?: { days: LedgerDayDto[]; overrides: PayslipDayOverride[]; plan?: Payslip['overtimePlan'] },
  ): Promise<{ payslip: Computed } | { skip: string }> {
    const end = lastDay(month);
    const who = { employeeId: person.id, role: person.role, employmentType: person.employmentType };
    // HR's edits go over the attendance ledger first: loss of pay and overtime both come from the result.
    if (person.role === 'WORKER' && (profile?.overtime?.type !== 'CUSTOM' || !profile.overtime.ratePerHour))
      return { skip: 'Set the worker’s hourly overtime rate' };
    const otRule = (await this.policies.on('overtime', end, who)) as OvertimePolicy;
    const overrides = dayIn?.overrides ?? [];
    const payDays = applyDayOverrides(dayIn?.days ?? [], overrides, countingFor(otRule, profile?.overtime));
    if (overrides.length > 0 && payDays.length > 0) {
      summary = summarize(payDays);
      if (cutoff) cutoff = { ...cutoff, days: payDays };
    }
    const basis = ((await this.policies.on('payCycle', end, who)) as { prorationBasis: ProrationBasis }).prorationBasis;
    const statutory = (await this.policies.on('statutory.in', end, who)) as IndiaStatutoryConfig;
    const days: Payslip['days'] = summary
      ? {
          days: summary.days,
          workingDays: summary.workingDays,
          present: summary.present,
          halfDays: summary.halfDays,
          absent: summary.absent,
          leave: summary.leave,
          holidays: summary.holidays,
          weeklyOffs: summary.weeklyOffs,
          lopDays: summary.lopDays,
          paidDays: summary.days - summary.lopDays,
        }
      : { days: daysInMonth(month), workingDays: daysInMonth(month), present: 0, halfDays: 0, absent: 0, leave: 0, holidays: 0, weeklyOffs: 0, lopDays: 0, paidDays: daysInMonth(month) };
    const warnings: Payslip['warnings'] = [];
    if (cutoff) {
      // The month's shape comes from the person's own days (no month summary for a settlement).
      const count = (s: string) => cutoff.days.filter((x) => x.status === s).length;
      Object.assign(days, {
        days: cutoff.days.length || days.days,
        workingDays: cutoff.days.filter((x) => x.working).length || days.workingDays,
        present: count('PRESENT'),
        halfDays: count('HALF_DAY'),
        absent: count('ABSENT'),
        leave: count('LEAVE'),
        holidays: count('HOLIDAY'),
        weeklyOffs: count('WEEKLY_OFF'),
      });
      // Not employed after the last working day: those days are unpaid, counted as the pay basis counts days.
      const after = cutoff.days.filter((x) => x.date > cutoff.lastWorkingDay);
      const before = cutoff.days.filter((x) => x.date <= cutoff.lastWorkingDay);
      const lopBefore = before.reduce((s, x) => s + (x.status === 'FUTURE' ? 0 : x.lop), 0);
      const lopAfter = basis === 'WORKING_DAYS' ? after.filter((x) => x.working).length : after.length;
      const lop = lopBefore + lopAfter;
      days.lopDays = lop;
      days.paidDays = days.days - (lopBefore + after.length);
      warnings.push({ code: 'LAST_MONTH', message: `Paid up to the last working day, ${cutoff.lastWorkingDay}.` });
    } else if (!summary) warnings.push({ code: 'NOT_TRACKED', message: 'Attendance is not tracked: paid for the full month.' });
    const { factor, explain } = prorationFactor(basis, days);
    // A previous salaried role can have a CTC revision that predates the worker assignment.
    const rev = person.role === 'WORKER' ? null : revisionOn(revs, end);
    const state = profile?.workState ?? undefined;

    let payBasis: Payslip['basis'];
    let lines: PayslipLine[];
    let stat: Payslip['statutory'] = { epfWages: 0, epsWages: 0, epfEmployee: 0, epfEmployer: 0, eps: 0, esiGross: 0, esiEmployee: 0, esiEmployer: 0, pt: 0 };
    let wagesFull = 0;

    if (rev) {
      const sal = await this.salaryOf(rev);
      if (!sal) return { skip: 'Its salary template is missing; set the salary again' };
      payBasis = 'STRUCTURE';
      const fullGross = rev.breakdown.monthly.gross;
      let result;
      try {
        result = prorateSalary({
          components: sal.components,
          full: sal.full,
          statutory,
          factor,
          factorExplain: explain,
          context: { state, month: Number(month.slice(5, 7)), esiCovered: esiApplies(statutory, fullGross / 100) },
        });
      } catch (e) {
        if (e instanceof StructureError) return { skip: e.message };
        throw e;
      }
      lines = result.lines;
      if (rev.effectiveFrom > `${month}-01`) warnings.push({ code: 'MID_MONTH_CHANGE', message: `Salary changed on ${rev.effectiveFrom}; the whole month uses the new salary.` });
      // Statutory figures for returns.
      const amt = (handler: string) =>
        sal.components.filter((c) => c.calc.type === 'STATUTORY' && c.calc.handler === handler).reduce((s, c) => s + (lines.find((l) => l.code === c.code)?.amount ?? 0), 0) / 100;
      const epfDef = sal.components.find((c) => c.calc.type === 'STATUTORY' && c.calc.handler === 'EPF');
      const earnings = lines.filter((l) => l.kind === 'EARNING');
      const grossPaid = earnings.reduce((s, l) => s + l.amount, 0) / 100;
      const wagesCodes = sal.components.filter((c) => c.kind === 'EARNING' && c.countsAsWages).map((c) => c.code);
      wagesFull = wagesCodes.reduce((s, c) => s + (sal.full[c] ?? 0), 0) / 100 || fullGross / 100;
      if (epfDef && epfDef.calc.type === 'STATUTORY') {
        const baseCodes = epfDef.calc.base?.length ? epfDef.calc.base : wagesCodes;
        const base = baseCodes.reduce((s, c) => s + (lines.find((l) => l.code === c)?.amount ?? 0), 0) / 100;
        const epfWages = statutory.epf.capAtCeiling ? Math.min(base, statutory.epf.wageCeiling) : base;
        const epsWages = Math.min(base, statutory.epf.wageCeiling);
        const eps = Math.round(epsWages * statutory.epf.epsRate);
        const epfEmployer = Math.round(epfWages * statutory.epf.employerRate);
        stat = { ...stat, epfWages: Math.round(epfWages), epsWages: Math.round(epsWages), epfEmployee: amt('EPF'), epfEmployer, eps };
      }
      const esiEmployee = amt('ESI');
      if (esiEmployee > 0) stat = { ...stat, esiGross: grossPaid, esiEmployee, esiEmployer: Math.ceil(grossPaid * statutory.esi.employerRate) };
      stat = { ...stat, pt: amt('PTAX') };
      if (stat.epfEmployee > 0 && !profile?.uan) warnings.push({ code: 'NO_UAN', message: 'EPF is deducted but there is no UAN in the HR profile.' });
      if (esiEmployee > 0 && !profile?.esiNumber) warnings.push({ code: 'NO_ESI_NUMBER', message: 'Covered by ESI but there is no ESI number in the HR profile.' });
    } else if (person.employmentType === 'CONTRACTUAL' && person.payBasis === 'MONTHLY') {
      if (!(person.fixedSalary > 0)) return { skip: 'No pay set' };
      payBasis = 'MONTHLY_FLAT';
      const p = Math.round(person.fixedSalary * 100);
      const partial = person.role === 'WORKER' && cutoff;
      lines = [{ code: 'PAY', name: 'Consolidated pay', kind: 'EARNING', full: p,
        amount: partial ? Math.round(p * factor) : p, explain: partial ? explain : 'Fixed monthly amount' }];
    } else if (person.employmentType === 'CONTRACTUAL') {
      if (!(person.dailyRate > 0)) return { skip: 'No daily rate set' };
      if (!summary && !cutoff?.days.length) return { skip: 'Paid by the day, but attendance is not tracked' };
      payBasis = 'DAILY';
      let worked = Math.max(0, days.workingDays - days.lopDays);
      if (person.role === 'WORKER') {
        if (profile?.paidWeeklyOffs === undefined || profile.paidHolidays === undefined)
          return { skip: 'Choose weekly off and holiday pay in Worker pay' };
        if (!payDays.length) return { skip: 'No attendance ledger for daily wages' };
        const until = cutoff?.lastWorkingDay ?? this.today();
        worked = 0;
        for (const day of payDays) {
          if (day.date > until || (profile.joiningDate && day.date < profile.joiningDate)) continue;
          if (day.status === 'WEEKLY_OFF') worked += Number(profile.paidWeeklyOffs);
          else if (day.status === 'HOLIDAY') worked += Number(profile.paidHolidays);
          else if (day.status === 'HALF_DAY') worked += 0.5;
          else if (day.status === 'PRESENT' || day.status === 'LEAVE') worked += day.paid;
        }
        days.paidDays = worked;
      }
      const amount = dailyPay(person.dailyRate, worked);
      lines = [{ code: 'WAGES', name: 'Daily wages', kind: 'EARNING', full: amount, amount, explain: `${worked} days × ₹${person.dailyRate}` }];
    } else {
      if (!(person.fixedSalary > 0)) return { skip: 'No salary set (no CTC and no fixed salary)' };
      payBasis = 'FIXED';
      const full = Math.round(person.fixedSalary * 100);
      lines = [{ code: 'SALARY', name: 'Salary', kind: 'EARNING', full, amount: Math.round(full * factor), explain: factor < 1 ? `${rupees(full)} × ${explain}` : 'Full month' }];
      warnings.push({ code: 'NO_CTC', message: 'No CTC set: the fixed salary is paid without EPF, ESI or professional tax.' });
      wagesFull = person.fixedSalary;
    }

    // Back pay: a salary dated into a month already paid on an older salary.
    const adjustments: PayslipAdjustment[] = [];
    const paidArrears = new Set(earlier.flatMap((p) => p.adjustments.filter((a) => a.source?.type === 'ARREARS').map((a) => `${(a.source as { month: string }).month}:${(a.source as { revisionId: string }).revisionId}`)));
    for (const old of earlier.filter((p) => p.month < month && (p.basis === 'STRUCTURE' || p.basis === 'FIXED'))) {
      const now = revisionOn(revs, lastDay(old.month));
      if (!now || now.id === old.revisionId || paidArrears.has(`${old.month}:${now.id}`)) continue;
      const sal = await this.salaryOf(now);
      if (!sal) continue;
      const oldStat = (await this.policies.on('statutory.in', lastDay(old.month), who)) as IndiaStatutoryConfig;
      const redo = prorateSalary({ components: sal.components, full: sal.full, statutory: oldStat, factor: old.factor, factorExplain: old.factorExplain, context: { state, month: Number(old.month.slice(5, 7)) } });
      const oldGross = old.lines.filter((l) => l.kind === 'EARNING').reduce((s, l) => s + l.amount, 0);
      const diff = redo.totals.gross - oldGross;
      if (diff > 0)
        adjustments.push({ id: randomUUID(), label: `Arrears for ${monthLabel(old.month)}`, kind: 'EARNING', amount: diff, note: `New salary from ${now.effectiveFrom}: ${rupees(redo.totals.gross)} instead of ${rupees(oldGross)}`, auto: true, source: { type: 'ARREARS', month: old.month, revisionId: now.id }, byId: null });
      else if (diff < 0) warnings.push({ code: 'NEGATIVE_ARREARS', message: `The salary for ${monthLabel(old.month)} went down after it was paid (${rupees(-diff)}); recover it by hand if needed.` });
    }

    // Leave paid out at a year end.
    const paidEncash = new Set(earlier.flatMap((p) => p.adjustments.filter((a) => a.source?.type === 'ENCASH').map((a) => (a.source as { key: string }).key)));
    for (const e of (await this.leaveLedger.forUser(person.id)).filter((x) => x.kind === 'ENCASH' && !x.key?.startsWith('EXIT:') && x.date <= lastDay(month) && x.days < 0)) {
      const key = `${e.typeCode}:${e.key}`;
      if (paidEncash.has(key) || wagesFull <= 0) continue;
      const amount = Math.round(((-e.days * wagesFull) / 26) * 100);
      adjustments.push({ id: randomUUID(), label: `Leave paid out: ${-e.days} days ${e.typeCode}`, kind: 'EARNING', amount, note: `${-e.days} × wages ${rupees(wagesFull * 100)} ÷ 26`, auto: true, source: { type: 'ENCASH', key }, byId: null });
    }

    for (const claim of (await this.expenses?.waitingForSalary(person.id)) ?? []) adjustments.push(expenseLine(claim));

    // Loans and advances: the monthly recovery (everything left, in a final settlement).
    for (const loan of this.loans ? await this.loans.list({ userId: person.id, status: 'ACTIVE' }) : []) {
      if (!cutoff && (loan.startMonth > month || loan.skipMonths.includes(month))) continue;
      const recovered = earlier.flatMap((p) => p.adjustments).filter((a) => a.source?.type === 'LOAN' && a.source.loanId === loan.id).reduce((s, a) => s + a.amount, 0);
      const outstanding = Math.round(loan.amount * 100) - recovered;
      if (outstanding <= 0) continue;
      // No monthly amount: everything owed, cut below to what the pay allows.
      const take = cutoff || loan.monthlyRecovery === null ? outstanding : Math.min(Math.round(loan.monthlyRecovery * 100), outstanding);
      adjustments.push({
        id: randomUUID(),
        label: loan.kind === 'ADVANCE' ? 'Advance recovery' : 'Loan recovery',
        kind: 'DEDUCTION',
        amount: take,
        note: `${rupees(take)} of ${rupees(loan.amount * 100)}; ${rupees(outstanding - take)} left after this`,
        auto: true,
        source: { type: 'LOAN', loanId: loan.id, balance: outstanding },
        byId: null,
      });
    }

    // Overtime: worked out from the days (with HR's edits) for everyone; paid when the company rule
    // says so, and always for a day HR set by hand.
    const otDays = payDays.filter((d) => (!cutoff || d.date <= cutoff.lastWorkingDay)
      && (person.role !== 'WORKER' || !profile?.joiningDate || d.date >= profile.joiningDate));
    // The person's own setting goes over the company's: their rate, the company rate, or none.
    // "Custom" pays even when the company rule is off; "no overtime" never pays, whatever HR types.
    const personRate = ratePerHourFor(otRule, profile?.overtime);
    const eligible = overtimeEligibility(otRule, profile?.overtime);
    const personOff = personRate === null;
    const allowed = eligible.allowed;
    const system: MinutesByKind = { ...NO_MINUTES };
    const paid: MinutesByKind = { ...NO_MINUTES };
    for (const d of otDays) {
      system[d.kind] += d.hoursOvertime;
      if (allowed) paid[d.kind] += d.overtimeMinutes;
    }
    // HR may hold some of this month's overtime back (it is due, and paid with a later month) and pay earlier dues now.
    const plan = dayIn?.plan;
    const rate = Math.round((personRate ?? 0) * 100);
    const split = splitCarry(paid, cutoff || personOff ? 0 : (plan?.carryMinutes ?? 0));
    const carryMinutes = totalMinutes(split.carried);
    const dueBefore = outstandingDue(earlier.filter((e) => e.month < month).map((e) => ({ carry: e.overtime?.carry, duePaid: e.overtime?.duePaid })));
    const duePaid = payFromDue(dueBefore, cutoff ? dueBefore.minutes : (plan?.payDueMinutes ?? 0));
    const overtime: PayslipOvertime = {
      allowed,
      rule: { ...otRule, ...countingFor(otRule, profile?.overtime) },
      ratePerHour: rate,
      personOff,
      system,
      paid: split.paid,
      ...(carryMinutes > 0 ? { carry: { minutes: carryMinutes, amount: overtimePay(split.carried, rate / 100) } } : {}),
      ...(dueBefore.minutes > 0 ? { dueBefore } : {}),
      ...(duePaid.minutes > 0 ? { duePaid } : {}),
      hr: null,
    };

    // TDS basis: salaried staff on a CTC or a fixed salary.
    let taxBasis: Payslip['taxBasis'] = null;
    if (person.employmentType === 'SALARIED' && (payBasis === 'STRUCTURE' || payBasis === 'FIXED')) {
      const cfg = (await this.policies.on('incomeTax', end, who)) as IncomeTaxConfig & { enabled: boolean };
      const fy = financialYear(month);
      const inYear = earlier.filter((p) => p.month >= fy.firstMonth && p.month < month);
      // Months of this financial year paid outside this system (before payroll started here): the
      // salary in force then, from the joining date on. TDS for them is unknown, so it is caught up.
      let outside = 0;
      for (let m = fy.firstMonth; m < month; m = nextMonth(m)) {
        if (inYear.some((p) => p.month === m)) continue;
        if (profile?.joiningDate && lastDay(m) < profile.joiningDate) continue;
        const then = revisionOn(revs, lastDay(m));
        outside += then ? then.breakdown.monthly.gross : person.fixedSalary * 100;
      }
      taxBasis = {
        paidSoFar: (inYear.reduce((s, p) => s + taxableGross(p), 0) + outside) / 100,
        tdsSoFar: inYear.flatMap((p) => p.adjustments).filter((a) => a.source?.type === 'TDS').reduce((s, a) => s + a.amount, 0) / 100,
        monthlyGross: rev ? rev.breakdown.monthly.gross / 100 : person.fixedSalary,
        final: !!cutoff,
        cfg,
      };
    }

    if (!profile?.bankAccountNumber) warnings.push({ code: 'NO_BANK', message: 'No bank account in the HR profile.' });
    const payslip: Computed = {
      month,
      userId: person.id,
      name: person.name,
      isWorker: person.role === 'WORKER',
      designation: person.designation,
      employeeCode: profile?.employeeCode ?? null,
      employmentType: person.employmentType,
      basis: payBasis,
      revisionId: rev?.id ?? null,
      templateName: rev?.templateName ?? null,
      ctcAnnual: rev?.ctcAnnual ?? null,
      days,
      factor,
      factorExplain: explain,
      lines,
      adjustments,
      totals: { gross: 0, deductions: 0, employer: 0, net: 0 },
      statutory: stat,
      warnings,
      bank: { accountName: profile?.bankAccountName ?? null, accountNumber: profile?.bankAccountNumber ?? null, ifsc: profile?.bankIfsc ?? null },
      ids: { uan: profile?.uan ?? null, esiNumber: profile?.esiNumber ?? null, pan: profile?.pan ?? null },
      workState: profile?.workState ?? null,
      overtime,
      ...(overrides.length ? { dayOverrides: overrides } : {}),
      ...(plan && (plan.carryMinutes > 0 || plan.payDueMinutes > 0) ? { overtimePlan: plan } : {}),
      dayRows: payDays.map(dayRowOf),
      taxBasis,
    };
    return { payslip: applyTds(applyOvertime(payslip)) };
  }

  /**
   * One person's payslip for a regular run, or why they are left out. Their manual adjustments and
   * HR's edits of their days come over from `kept`, the draft being worked out again.
   */
  private async personSlip(
    p: StaffRecord,
    month: string,
    ctx: { summary: LedgerSummaryDto | undefined; days: LedgerDayDto[]; revs: SalaryRevision[] },
    kept: Payslip | undefined,
  ): Promise<{ payslip: Computed } | { skip: string; visible: boolean } | { ignore: true }> {
    const [profile, earlier] = await Promise.all([this.profiles.find(p.id), this.repo.payslipsForUser(p.id)]);
    if (profile?.status === 'EXITED') return { ignore: true };
    if (profile?.lastWorkingDay && profile.lastWorkingDay <= lastDay(month)) return { skip: `Leaving on ${profile.lastWorkingDay}: paid in their final settlement`, visible: true };
    const finalizedEarlier: Payslip[] = [];
    for (const e of earlier) {
      const run = await this.repo.findRun(e.runId);
      if (run && slipFinal(e, run)) finalizedEarlier.push(e);
    }
    const out = await this.computeOne(p, month, ctx.summary, profile, ctx.revs, finalizedEarlier, undefined, { days: ctx.days, overrides: kept?.dayOverrides ?? [], plan: await this.planOf(p.id, month, kept) });
    if ('skip' in out) return { skip: out.skip, visible: p.role !== 'ADMIN' || p.attendanceType !== null };
    const manual = kept?.adjustments.filter((a) => !a.auto) ?? [];
    // HR's own loan amounts for the month survive a recalculation (never above what is owed).
    const heldLoans = new Map((kept?.adjustments ?? []).filter((a) => a.overridden && a.source?.type === 'LOAN').map((a) => [(a.source as { loanId: string }).loanId, a]));
    const adjustments = out.payslip.adjustments.map((a) => {
      const held = a.source?.type === 'LOAN' ? heldLoans.get(a.source.loanId) : undefined;
      if (!held || a.source?.type !== 'LOAN') return a;
      const amount = Math.min(held.amount, a.source.balance);
      return { ...a, amount, overridden: true, note: `${rupees(amount)} by HR of ${rupees(a.source.balance)} owed; ${rupees(a.source.balance - amount)} left after this` };
    });
    return { payslip: applyTds({ ...out.payslip, adjustments: [...adjustments, ...manual] }) };
  }

  /** Every payslip of a month; manual adjustments and day edits of `keep` are carried over. */
  private async computeAll(month: string, keep: Payslip[]): Promise<{ payslips: Computed[]; skipped: PayrollRun['skipped']; notes: string[] }> {
    const [staff, ledger, allRevs] = await Promise.all([this.staff.all(), this.ledger.forMonth(month), this.revisions.all()]);
    const summaries = new Map(ledger.rows.map((r) => [r.userId, r.summary]));
    const allDays = await this.ledger.daysOfMonth(month);
    const payslips: Computed[] = [];
    const skipped: PayrollRun['skipped'] = [];
    for (const p of staff.filter((s) => s.active || summaries.get(s.id)?.present).sort((a, b) => a.name.localeCompare(b.name))) {
      const out = await this.personSlip(p, month, { summary: summaries.get(p.id), days: allDays.get(p.id) ?? [], revs: allRevs.filter((r) => r.userId === p.id) }, keep.find((k) => k.userId === p.id));
      if ('ignore' in out) continue;
      if ('skip' in out) {
        if (out.visible) skipped.push({ userId: p.id, name: p.name, reason: out.skip });
        continue;
      }
      payslips.push(out.payslip);
    }
    const notes: string[] = [];
    if (month >= this.today().slice(0, 7)) notes.push('The month is not over yet: days from today on are counted as paid. Recalculate after the month ends.');
    return { payslips, skipped, notes };
  }

  // ---- runs ----

  private async names(ids: Array<string | null>) {
    return this.people.names([...new Set(ids.filter((x): x is string => !!x))]);
  }

  private async runDto(r: PayrollRun): Promise<PayrollRunDto> {
    const names = await this.names([r.createdById, r.finalizedById, ...r.history.map((h) => h.byId)]);
    const subject = r.subjectUserId ? ((await this.staff.all()).find((s) => s.id === r.subjectUserId) ?? null) : null;
    return {
      id: r.id,
      kind: r.kind,
      subject: r.subjectUserId ? { userId: r.subjectUserId, name: subject?.name ?? 'Someone' } : null,
      month: r.month,
      status: r.status,
      revision: r.revision,
      totals: r.totals,
      skipped: r.skipped,
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
      createdByName: r.createdById ? (names.get(r.createdById) ?? null) : null,
      finalizedAt: r.finalizedAt?.toISOString() ?? null,
      finalizedByName: r.finalizedById ? (names.get(r.finalizedById) ?? null) : null,
      paidOn: r.paidOn,
      paymentRef: r.paymentRef,
      history: r.history.map((h) => ({ at: h.at.toISOString(), byName: h.byId ? (names.get(h.byId) ?? null) : null, action: h.action, note: h.note })),
    };
  }

  private async payslipDto(p: Payslip, status: PayrollStatus): Promise<PayslipDto> {
    const names = await this.names(p.adjustments.map((a) => a.byId));
    return {
      id: p.id,
      runId: p.runId,
      month: p.month,
      status,
      userId: p.userId,
      name: p.name,
      isWorker: p.isWorker ?? false,
      designation: p.designation,
      employeeCode: p.employeeCode,
      employmentType: p.employmentType,
      basis: p.basis,
      templateName: p.templateName,
      ctcAnnual: p.ctcAnnual,
      days: p.days,
      factorExplain: p.factorExplain,
      lines: p.lines,
      adjustments: p.adjustments.map((a) => ({ id: a.id, label: a.label, kind: a.kind, amount: a.amount, note: a.note, auto: a.auto, ...(a.source?.type === 'LOAN' ? { loan: { loanId: a.source.loanId, balance: a.source.balance, max: Math.max(0, Math.min(a.source.balance, p.totals.net + a.amount)), overridden: a.overridden === true } } : {}), byName: a.byId ? (names.get(a.byId) ?? null) : null })),
      totals: p.totals,
      warnings: p.warnings,
      bank: { accountName: p.bank.accountName, accountLast4: p.bank.accountNumber ? p.bank.accountNumber.slice(-4) : null, ifsc: p.bank.ifsc },
      ids: { uan: p.ids.uan, esiNumber: p.ids.esiNumber, pan: p.ids.pan ? `${p.ids.pan.slice(0, 2)}•••••${p.ids.pan.slice(-3)}` : null },
      workState: p.workState,
      overtime: p.overtime ? overtimeDto(p.overtime) : null,
      dayRows: p.dayRows ?? [],
      company: await this.company(),
    };
  }

  async list(): Promise<PayrollRunDto[]> {
    const runs = (await this.repo.listRuns()).sort((a, b) => b.month.localeCompare(a.month));
    return Promise.all(runs.map((r) => this.runDto(r)));
  }

  /** A draft payslip made before day rows were kept has none; work those people out again once. */
  private async fillDays(run: PayrollRun, slips: Payslip[]): Promise<Payslip[]> {
    if (run.kind !== 'REGULAR' || run.status !== 'DRAFT') return slips;
    const lacking = (p: Payslip) =>
      !slipFinal(p, run) && (p.dayRows === undefined || (p.dayRows.length === 0 && p.days.present + p.days.halfDays + p.days.absent + p.days.leave > 0));
    const out: Payslip[] = [];
    let changed = false;
    for (const p of slips) {
      if (!lacking(p)) {
        out.push(p);
        continue;
      }
      try {
        const fresh = await this.redo(run, p.userId, p);
        // Nothing to show after all (no days kept for them): leave the payslip as it was.
        if (!fresh.dayRows?.length) {
          out.push(p);
          continue;
        }
        const next: Payslip = { ...fresh, id: p.id, runId: p.runId };
        await this.repo.savePayslip(next);
        out.push(next);
        changed = true;
      } catch {
        out.push(p);
      }
    }
    if (changed) await this.refreshTotals(run);
    return out;
  }

  /** Works one person's draft out again from attendance (their days table, overtime and totals). */
  async refreshPerson(actorId: string, runId: string, userId: string): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const fresh = await this.redo(run, userId, slip);
    await this.repo.savePayslip({ ...fresh, id: slip.id, runId: slip.runId });
    await this.refreshTotals(run);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'payslip', entityId: slip.id, action: 'REFRESH', before: null, after: { net: fresh.totals.net }, note: null });
    return this.detail(runId);
  }

  async detail(id: string): Promise<PayrollRunDetailDto> {
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    const slips = await this.fillDays(run, await this.repo.payslips(id));
    const lastWorkingDay = run.kind === 'SETTLEMENT' && run.subjectUserId
      ? (await this.profiles.find(run.subjectUserId))?.lastWorkingDay ?? null : null;
    return { ...(await this.runDto(run)), lastWorkingDay, payslips: await Promise.all(slips.sort((a, b) => a.name.localeCompare(b.name)).map((p) => this.payslipDto(p, slipStatus(p, run)))) };
  }

  private totalsOf(slips: Array<Pick<Payslip, 'totals' | 'warnings'>>): PayrollRun['totals'] {
    return slips.reduce(
      (t, p) => ({
        people: t.people + 1,
        gross: t.gross + p.totals.gross,
        deductions: t.deductions + p.totals.deductions,
        employer: t.employer + p.totals.employer,
        net: t.net + p.totals.net,
        warnings: t.warnings + p.warnings.length,
      }),
      { people: 0, gross: 0, deductions: 0, employer: 0, net: 0, warnings: 0 },
    );
  }

  async create(actorId: string, month: string): Promise<PayrollRunDetailDto> {
    if (month > this.today().slice(0, 7)) throw AppError.badRequest('That month has not started yet.');
    if (await this.repo.findRunByMonth(month)) throw AppError.conflict('There is already a payroll run for that month.');
    const { payslips, skipped, notes } = await this.computeAll(month, []);
    const at = this.clock.now();
    const run = await this.repo.createRun({
      kind: 'REGULAR',
      subjectUserId: null,
      month,
      status: 'DRAFT',
      revision: 1,
      totals: this.totalsOf(payslips),
      skipped,
      notes,
      createdById: actorId,
      createdAt: at,
      finalizedById: null,
      finalizedAt: null,
      paidOn: null,
      paymentRef: null,
      history: [{ at, byId: actorId, action: 'Created', note: null }],
    });
    await this.repo.replacePayslips(run.id, payslips);
    await this.audit.record({ at, actorId, entity: 'payrollRun', entityId: run.id, action: 'CREATE', before: null, after: { month }, note: null });
    return this.detail(run.id);
  }

  private async draft(id: string): Promise<PayrollRun> {
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    if (run.status !== 'DRAFT') throw AppError.conflict('This run is finalized. An Admin can reopen it with a reason.');
    return run;
  }

  async recalculate(actorId: string, id: string): Promise<PayrollRunDetailDto> {
    const run = await this.draft(id);
    const { payslips, skipped, notes } =
      run.kind === 'SETTLEMENT'
        ? await this.computeSettlement(run.subjectUserId!, await this.repo.payslips(id))
        : await this.computeAll(run.month, await this.repo.payslips(id));
    // People already finalized keep their payslip exactly as it is.
    const frozen = (await this.repo.payslips(id)).filter((p) => slipFinal(p, run)).map((p) => p.userId);
    await this.repo.replaceDrafts(id, frozen, payslips);
    await this.repo.updateRun(id, ['DRAFT'], { totals: this.totalsOf(await this.repo.payslips(id)), skipped, notes, history: [...run.history, { at: this.clock.now(), byId: actorId, action: 'Recalculated', note: null }] });
    return this.detail(id);
  }

  private async slipOf(runId: string, userId: string): Promise<Payslip> {
    const slip = (await this.repo.payslips(runId)).find((p) => p.userId === userId);
    if (!slip) throw AppError.notFound('That person is not in this run.');
    return slip;
  }

  /** Only a draft payslip can change; a finalized one is that person's frozen record. */
  private open(slip: Payslip, run: PayrollRun): void {
    if (slipFinal(slip, run)) throw AppError.conflict(`${slip.name}'s payslip is finalized. An Admin can reopen it with a reason.`);
  }

  private async refreshTotals(run: PayrollRun) {
    await this.repo.updateRun(run.id, ['DRAFT'], { totals: this.totalsOf(await this.repo.payslips(run.id)) });
  }

  async addAdjustment(actorId: string, runId: string, userId: string, body: { label: string; kind: 'EARNING' | 'DEDUCTION'; amount: number; note: string | null }): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const adj: PayslipAdjustment = { id: randomUUID(), label: body.label, kind: body.kind, amount: Math.round(body.amount * 100), note: body.note, auto: false, source: null, byId: actorId };
    await this.repo.savePayslip(applyTds(applyOvertime({ ...slip, adjustments: [...slip.adjustments, adj] })));
    await this.refreshTotals(run);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'payslip', entityId: slip.id, action: 'ADJUST', before: null, after: { label: adj.label, kind: adj.kind, amount: adj.amount }, note: body.note });
    return this.detail(runId);
  }

  /** HR sets how much of a loan or advance is taken this month: 0 up to what is owed and what the pay can carry. */
  async setLoanRecovery(actorId: string, runId: string, userId: string, adjustmentId: string, body: { amount: number; note: string | null }): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const adj = slip.adjustments.find((a) => a.id === adjustmentId);
    if (!adj || adj.source?.type !== 'LOAN') throw AppError.notFound('No such loan recovery on this payslip.');
    const paise = Math.round(body.amount * 100);
    const max = Math.min(adj.source.balance, slip.totals.net + adj.amount);
    if (paise > adj.source.balance) throw AppError.badRequest(`Only ${rupees(adj.source.balance)} is owed.`);
    if (paise > max) throw AppError.badRequest(`Pay can carry at most ${rupees(Math.max(0, max))} this month; the rest stays in the balance.`);
    const edited: PayslipAdjustment = { ...adj, amount: paise, overridden: true, byId: actorId, note: `${rupees(paise)} by HR of ${rupees(adj.source.balance)} owed; ${rupees(adj.source.balance - paise)} left after this${body.note ? ` (${body.note})` : ''}` };
    await this.repo.savePayslip(applyTds(applyOvertime({ ...slip, adjustments: slip.adjustments.map((a) => (a.id === adjustmentId ? edited : a)) })));
    await this.refreshTotals(run);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'payslip', entityId: slip.id, action: 'LOAN_RECOVERY', before: { amount: adj.amount }, after: { amount: paise }, note: body.note });
    return this.detail(runId);
  }

  async removeAdjustment(actorId: string, runId: string, userId: string, adjustmentId: string): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const adj = slip.adjustments.find((a) => a.id === adjustmentId);
    if (!adj) throw AppError.notFound('No such adjustment.');
    if (adj.source?.type === 'EXPENSE') throw AppError.badRequest('This is an expense claim: set it to be paid separately under Expenses.');
    if (adj.auto) throw AppError.badRequest('Arrears and leave paid out come from the records; change those and recalculate.');
    await this.repo.savePayslip(applyTds(applyOvertime({ ...slip, adjustments: slip.adjustments.filter((a) => a.id !== adjustmentId) })));
    await this.refreshTotals(run);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'payslip', entityId: slip.id, action: 'REMOVE_ADJUSTMENT', before: { label: adj.label, amount: adj.amount }, after: null, note: null });
    return this.detail(runId);
  }

  /**
   * HR edits a person's days of the draft month by hand (status, in, out, overtime). The edits
   * replace the person's earlier ones, go over the attendance records when the payslip is worked
   * out, and are kept when the run is recalculated. Draft only.
   */
  async setDays(actorId: string, runId: string, userId: string, body: SetPayslipDaysBodyDto): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const rows = slip.dayRows ?? [];
    if (rows.length === 0) throw AppError.badRequest('Their attendance is not tracked for this month, so there are no days to edit.');
    const problems: Array<{ path: string[]; message: string }> = [];
    const seen = new Set<string>();
    body.overrides.forEach((o, i) => {
      if (!rows.some((r) => r.date === o.date)) problems.push({ path: ['overrides', String(i), 'date'], message: `${o.date} is not a day of this payslip` });
      if (seen.has(o.date)) problems.push({ path: ['overrides', String(i), 'date'], message: `${o.date} is listed twice` });
      seen.add(o.date);
    });
    if (problems.length) throw AppError.badRequest('Those day edits are not valid.', problems);
    const overrides: PayslipDayOverride[] = body.overrides
      .map((o) => ({
        date: o.date,
        ...(o.status !== undefined ? { status: o.status } : {}),
        ...(o.inTime !== undefined ? { inTime: o.inTime } : {}),
        ...(o.outTime !== undefined ? { outTime: o.outTime } : {}),
        ...(o.overtimeMinutes !== undefined ? { overtimeMinutes: o.overtimeMinutes } : {}),
        ...(o.note ? { note: o.note } : {}),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const next: Payslip = { ...slip, dayOverrides: overrides };
    const fresh = await this.redo(run, userId, next);
    await this.repo.savePayslip({ ...fresh, id: slip.id, runId: slip.runId });
    await this.refreshTotals(run);
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: 'payslip',
      entityId: slip.id,
      action: 'DAYS_SET',
      before: { edited: (slip.dayOverrides ?? []).length, overtimeMinutes: totalMinutes(overtimeResult(slip.overtime ?? NO_OVERTIME).effective), lopDays: slip.days.lopDays, net: slip.totals.net },
      after: { edited: overrides, overtimeMinutes: totalMinutes(overtimeResult(fresh.overtime ?? NO_OVERTIME).effective), lopDays: fresh.days.lopDays, net: fresh.totals.net },
      note: null,
    });
    return this.detail(runId);
  }

  /** The payslip worked out again with `next`'s edits (day edits, overtime plan) over it. */
  private async redo(run: PayrollRun, userId: string, next: Payslip): Promise<Computed> {
    let fresh: Computed;
    if (run.kind === 'SETTLEMENT') {
      const r = await this.computeSettlement(run.subjectUserId!, [next]);
      if (!r.payslips[0]) throw AppError.badRequest(r.skipped[0]?.reason ?? 'The payslip could not be worked out again.');
      fresh = r.payslips[0];
    } else {
      const person = (await this.staff.all()).find((s) => s.id === userId);
      if (!person) throw AppError.notFound('That person is not on the staff list any more.');
      // Only this person's month is read (their summary is their own days summed), not everyone's.
      const [days, allRevs] = await Promise.all([this.ledger.personDays(userId, run.month), this.revisions.all()]);
      const out = await this.personSlip(person, run.month, { summary: days.length ? summarize(days as never) : undefined, days, revs: allRevs.filter((r) => r.userId === userId) }, next);
      if ('payslip' in out) fresh = out.payslip;
      else throw AppError.badRequest('skip' in out ? out.skip : 'The payslip could not be worked out again.');
    }
    return fresh;
  }

  /** HR's overtime choice for the person and month: the saved one, else what the draft held. */
  private async planOf(userId: string, month: string, kept: Payslip | undefined): Promise<Payslip['overtimePlan']> {
    const d = await this.decisions?.find(userId, month);
    return d ? { carryMinutes: d.carryMinutes, payDueMinutes: d.payDueMinutes } : kept?.overtimePlan;
  }

  /** What a month's payroll did with one person's overtime (before any payroll: nothing). */
  async overtimePayout(userId: string, month: string): Promise<OvertimePayoutDto> {
    return (await this.overtimePayouts([userId], month)).get(userId)!;
  }

  /** The same for many people, reading the month's run, payslips, choices and earlier runs once. */
  async overtimePayouts(userIds: string[], month: string): Promise<Map<string, OvertimePayoutDto>> {
    const [run, decisions, runs] = await Promise.all([this.repo.findRunByMonth(month), this.decisions?.forMonth(month) ?? Promise.resolve([]), this.repo.listRuns()]);
    const slips = run ? await this.repo.payslips(run.id) : [];
    const slipOf = new Map(slips.map((p) => [p.userId, p]));
    const decided = new Map(decisions.map((d) => [d.userId, d]));
    const runBy = new Map(runs.map((r) => [r.id, r]));
    const out = new Map<string, OvertimePayoutDto>();
    await Promise.all(
      userIds.map(async (userId) => {
        const slip = slipOf.get(userId);
        const o = slip?.overtime ?? null;
        const paid = o ? overtimeResult(o) : { effective: NO_MINUTES, amount: 0 };
        let before = o?.dueBefore ?? null;
        if (!o) {
          const earlier = (await this.repo.payslipsForUser(userId)).filter((e) => e.month < month && runBy.has(e.runId) && slipFinal(e, runBy.get(e.runId)!));
          before = outstandingDue(earlier.map((e) => ({ carry: e.overtime?.carry, duePaid: e.overtime?.duePaid })));
        }
        const d = decided.get(userId);
        out.set(userId, {
          status: !run || !slip ? 'NOT_RUN' : slipFinal(slip, run) ? 'FINALIZED' : 'DRAFT',
          runId: run?.id ?? null,
          paidMinutes: totalMinutes(paid.effective),
          paidAmount: paid.amount,
          dueMinutes: o?.carry?.minutes ?? 0,
          dueAmount: o?.carry?.amount ?? 0,
          previousDueMinutes: before?.minutes ?? 0,
          previousDueAmount: before?.amount ?? 0,
          duePaidMinutes: o?.duePaid?.minutes ?? 0,
          duePaidAmount: o?.duePaid?.amount ?? 0,
          decision: d ? { carryMinutes: d.carryMinutes, payDueMinutes: d.payDueMinutes } : null,
        });
      }),
    );
    return out;
  }

  /** Everyone's overtime for a month: earned, paid, held back and dues from before. */
  async overtimeSheet(month: string): Promise<OvertimeSheetDto> {
    const [sheet, staff] = await Promise.all([this.ledger.overtimeSheet(month), this.staff.all()]);
    const active = staff.filter((x) => x.active);
    // Everyone is looked up together; people with nothing earned but dues from before still show.
    const payouts = await this.overtimePayouts(active.map((x) => x.id), month);
    const rows = sheet.rows.map((r) => ({ ...r, payout: payouts.get(r.userId)! }));
    const have = new Set(rows.map((r) => r.userId));
    for (const s of active.filter((x) => !have.has(x.id))) {
      const payout = payouts.get(s.id)!;
      if (payout.previousDueMinutes > 0 || payout.dueMinutes > 0 || payout.paidMinutes > 0)
        rows.push({ userId: s.id, name: s.name, designation: s.designation, allowed: false, totalMinutes: 0, byKind: { ...NO_MINUTES }, ratePerHour: null, payout });
    }
    return { month, rows: rows.sort((a, b) => b.totalMinutes - a.totalMinutes || a.name.localeCompare(b.name)) };
  }

  /** One person's overtime days with what payroll did with them. */
  async overtimeOfPerson(viewer: { id: string; canViewAll: boolean }, userId: string, month: string): Promise<OvertimeMonthDto> {
    const o = await this.ledger.overtimeOf(viewer, userId, month);
    return { ...o, payout: await this.overtimePayout(userId, month) };
  }

  /**
   * HR's overtime choice made from the Overtime page, before or while the month's payroll is a
   * draft. Saved for the person and month; a draft payslip is worked out again with it.
   */
  async decideOvertime(actorId: string, userId: string, body: { month: string; carryMinutes: number; payDueMinutes: number }): Promise<{ saved: boolean; reason: string | null }> {
    const run = await this.repo.findRunByMonth(body.month);
    const slipNow = run ? (await this.repo.payslips(run.id)).find((x) => x.userId === userId) : undefined;
    if (run && slipNow && slipFinal(slipNow, run)) throw AppError.conflict('Their payslip for that month is finalized. Reopen it to change overtime, or pay it with the next month.');
    const person = (await this.staff.all()).find((x) => x.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const o = await this.ledger.overtimeOf({ id: actorId, canViewAll: true }, userId, body.month);
    const dues = (await this.overtimePayout(userId, body.month)).previousDueMinutes;
    if (!o.allowed && dues === 0) return { saved: false, reason: 'Overtime is not paid by their setting. Allow it in their customization first.' };
    const plan = { carryMinutes: Math.max(0, Math.floor(body.carryMinutes)), payDueMinutes: Math.max(0, Math.floor(body.payDueMinutes)) };
    const at = this.clock.now();
    const before = await this.decisions?.find(userId, body.month);
    await this.decisions?.save({ userId, month: body.month, ...plan, byId: actorId, at });
    await this.audit.record({ at, actorId, entity: 'overtimeDecision', entityId: `${userId}:${body.month}`, action: 'CHOICE', before: before ? { carryMinutes: before.carryMinutes, payDueMinutes: before.payDueMinutes } : null, after: plan, note: null });
    const slip = slipNow;
    if (run && slip) {
      const fresh = await this.redo(run, userId, { ...slip, overtimePlan: plan.carryMinutes || plan.payDueMinutes ? plan : undefined });
      await this.repo.savePayslip({ ...fresh, id: slip.id, runId: slip.runId });
      await this.refreshTotals(run);
    }
    return { saved: true, reason: null };
  }

  /** The same choice for several people: pay all, hold all back, or pay their dues. */
  async decideOvertimeMany(actorId: string, body: { month: string; userIds: string[]; action: 'PAY_ALL' | 'HOLD_ALL' | 'PAY_DUES' }): Promise<OvertimeDecisionResultDto> {
    const names = new Map((await this.staff.all()).map((x) => [x.id, x.name]));
    const ALL = 24 * 60 * 31;
    let saved = 0;
    const skipped: OvertimeDecisionResultDto['skipped'] = [];
    for (const userId of body.userIds) {
      const was = await this.decisions?.find(userId, body.month);
      // Paying dues leaves the choice about this month's overtime as it was.
      const plan =
        body.action === 'PAY_ALL' ? { carryMinutes: 0, payDueMinutes: was?.payDueMinutes ?? 0 } : body.action === 'HOLD_ALL' ? { carryMinutes: ALL, payDueMinutes: was?.payDueMinutes ?? 0 } : { carryMinutes: was?.carryMinutes ?? 0, payDueMinutes: ALL * 12 };
      try {
        const r = await this.decideOvertime(actorId, userId, { month: body.month, ...plan });
        if (r.saved) saved += 1;
        else skipped.push({ userId, name: names.get(userId) ?? 'Someone', reason: r.reason ?? 'Skipped' });
      } catch (e) {
        if (!(e instanceof AppError) || e.statusCode !== 409) throw e;
        skipped.push({ userId, name: names.get(userId) ?? 'Someone', reason: 'Their payslip for that month is finalized.' });
      }
    }
    return { saved, skipped };
  }

  /** One person's overtime history: day edits, HR's choices, and what each payroll paid or held back. */
  async overtimeHistory(userId: string): Promise<OvertimeHistoryDto> {
    const person = (await this.staff.all()).find((x) => x.id === userId);
    if (!person) throw AppError.notFound('No such staff member.');
    const events: Array<OvertimeHistoryDto['events'][number] & { by: string | null }> = [];
    const words = (a: unknown): string => {
      const x = (a ?? {}) as { status?: string; overtimeMinutes?: number; inTime?: string | null; outTime?: string | null };
      return [x.status ? x.status.replace('_', ' ').toLowerCase() : '', x.inTime || x.outTime ? `${x.inTime ?? '—'} to ${x.outTime ?? '—'}` : '', x.overtimeMinutes !== undefined ? `overtime ${hoursText(x.overtimeMinutes)}` : ''].filter(Boolean).join(', ');
    };
    for (const e of await this.audit.list({ entity: 'attendanceDay', limit: 1000 })) {
      if (!e.entityId.startsWith(`${userId}:`)) continue;
      const date = e.entityId.split(':')[1]!;
      events.push({ at: e.at.toISOString(), kind: 'DAY_EDITED', month: date.slice(0, 7), title: e.action === 'DELETE' ? `Edit of ${date} undone` : `Day ${date} edited`, detail: e.action === 'DELETE' ? null : (words(e.after) || null), by: e.actorId, byName: null });
    }
    for (const e of await this.audit.list({ entity: 'overtimeDecision', limit: 1000 })) {
      if (!e.entityId.startsWith(`${userId}:`)) continue;
      const month = e.entityId.split(':')[1]!;
      const a = (e.after ?? {}) as { carryMinutes?: number; payDueMinutes?: number };
      const parts = [(a.carryMinutes ?? 0) > 0 ? ((a.carryMinutes ?? 0) >= 24 * 60 * 31 ? 'hold all back' : `hold ${hoursText(a.carryMinutes ?? 0)} back`) : 'pay this month in full', (a.payDueMinutes ?? 0) > 0 ? 'pay earlier dues' : ''].filter(Boolean);
      events.push({ at: e.at.toISOString(), kind: 'CHOICE', month, title: `Choice for ${monthLabel(month)}`, detail: parts.join('; '), by: e.actorId, byName: null });
    }
    for (const p of await this.repo.payslipsForUser(userId)) {
      const run = await this.repo.findRun(p.runId);
      if (!run || !slipFinal(p, run) || !p.overtime) continue;
      const at = (p.finalizedAt ?? run.finalizedAt ?? run.createdAt).toISOString();
      const paid = overtimeResult(p.overtime);
      if (paid.amount > 0) events.push({ at, kind: 'PAID', month: p.month, title: `Paid with the ${monthLabel(p.month)} payslip`, detail: `${hoursText(totalMinutes(paid.effective))} · ${rupees(paid.amount)}`, by: run.finalizedById, byName: null });
      if (p.overtime.carry) events.push({ at, kind: 'HELD', month: p.month, title: `Held back from ${monthLabel(p.month)}`, detail: `${hoursText(p.overtime.carry.minutes)} · ${rupees(p.overtime.carry.amount)} due`, by: run.finalizedById, byName: null });
      if (p.overtime.duePaid) events.push({ at, kind: 'DUES_PAID', month: p.month, title: `Earlier dues paid with ${monthLabel(p.month)}`, detail: `${hoursText(p.overtime.duePaid.minutes)} · ${rupees(p.overtime.duePaid.amount)}`, by: run.finalizedById, byName: null });
    }
    const names = await this.names(events.map((e) => e.by));
    return { userId, name: person.name, events: events.sort((a, b) => b.at.localeCompare(a.at)).map(({ by, ...e }) => ({ ...e, byName: by ? (names.get(by) ?? null) : null })) };
  }

  /**
   * HR chooses what happens to overtime on a draft payslip: hold some of this month's back (it is
   * due, and can be paid with a later month) and pay some of the dues of earlier months now.
   */
  async setOvertimePlan(actorId: string, runId: string, userId: string, body: { carryMinutes: number; payDueMinutes: number }): Promise<PayrollRunDetailDto> {
    const run = await this.draft(runId);
    const slip = await this.slipOf(runId, userId);
    this.open(slip, run);
    const plan = { carryMinutes: Math.max(0, Math.floor(body.carryMinutes)), payDueMinutes: Math.max(0, Math.floor(body.payDueMinutes)) };
    await this.decisions?.save({ userId, month: run.month, ...plan, byId: actorId, at: this.clock.now() });
    const fresh = await this.redo(run, userId, { ...slip, overtimePlan: plan.carryMinutes || plan.payDueMinutes ? plan : undefined });
    await this.repo.savePayslip({ ...fresh, id: slip.id, runId: slip.runId });
    await this.refreshTotals(run);
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: 'payslip',
      entityId: slip.id,
      action: 'OVERTIME_PLAN',
      before: slip.overtimePlan ?? null,
      after: { ...plan, carried: fresh.overtime?.carry ?? null, duePaid: fresh.overtime?.duePaid ?? null, net: fresh.totals.net },
      note: null,
    });
    return this.detail(runId);
  }

  /** Why a payslip cannot be finalized yet; null when it can. */
  private blocker(p: Payslip): string | null {
    if (p.totals.net < 0) return 'Net pay is below zero: deductions are more than the pay. Reduce or remove a deduction first.';
    return null;
  }

  /**
   * Finalizes payslips one by one: the people given, or everyone who is ready. A finalized payslip
   * is that person's frozen record (their days, leave and overtime for the month stop changing) and
   * they can see it. The run becomes finalized once everyone is. Someone with a problem (net pay
   * below zero) is left as a draft; asking for them by name says why not.
   */
  async finalize(actorId: string, id: string, userIds?: string[], zeroReason?: string): Promise<PayrollRunDetailDto> {
    const run = await this.draft(id);
    const slips = await this.repo.payslips(id);
    const open = slips.filter((p) => !slipFinal(p, run));
    let settlementDay: string | undefined;
    let settlementNote: string | null = null;
    if (run.kind === 'SETTLEMENT') {
      const profile = run.subjectUserId ? await this.profiles.find(run.subjectUserId) : null;
      if (!profile?.lastWorkingDay || !profile.resignedOn || !['NOTICE', 'EXITED'].includes(profile.status))
        throw AppError.badRequest('A settlement requires a recorded resignation and last working day.');
      settlementDay = profile.lastWorkingDay;
      if (this.clock.now() < scheduledCutoff(settlementDay))
        throw AppError.badRequest('Finalize only after the last working day (' + settlementDay + ', IST).');
      if (slips.length !== 1 || open.length !== 1 || open[0]?.userId !== run.subjectUserId || run.skipped.length)
        throw AppError.badRequest('Settlement requires one valid payslip for this employee. Recalculate first.');
      if (open[0].totals.net === 0) {
        settlementNote = zeroReason?.trim() || null;
        if (!settlementNote || settlementNote.length > 300)
          throw AppError.badRequest('Give a reason for zero net settlement (up to 300 characters).');
      }
    }
    const chosen = userIds ? open.filter((p) => userIds.includes(p.userId)) : open;
    if (userIds) {
      const unknown = userIds.filter((u) => !open.some((p) => p.userId === u));
      if (unknown.length) throw AppError.badRequest('Some of those people are not in this draft, or are already finalized.');
      const blocked = chosen.map((p) => ({ p, why: this.blocker(p) })).filter((x) => x.why);
      if (blocked.length) throw AppError.badRequest(`Cannot finalize: ${blocked.map((x) => `${x.p.name} (${x.why})`).join('; ')}`);
    }
    // A claim on a draft may since have been paid, cancelled or put on another payslip.
    const stale: Payslip[] = [];
    for (const p of chosen) {
      const claimed = p.adjustments.flatMap((a) => (a.source?.type === 'EXPENSE' ? [a.source.claimId] : []));
      if (claimed.length === 0) continue;
      const waiting = new Set(((await this.expenses?.waitingForSalary(p.userId)) ?? []).map((c) => c.id));
      if (claimed.some((c) => !waiting.has(c))) stale.push(p);
    }
    if (stale.length) throw AppError.conflict(`Recalculate first: an expense on the payslip of ${stale.map((p) => p.name).join(', ')} has changed.`);
    const ready = userIds ? chosen : chosen.filter((p) => !this.blocker(p));
    if (ready.length === 0 && open.length > 0) throw AppError.badRequest('Nobody is ready to finalize: fix what is flagged first.');
    const at = this.clock.now();
    for (const p of ready) await this.repo.savePayslip({ ...p, status: 'FINALIZED', finalizedAt: at, finalizedById: actorId });
    const everyone = ready.length === open.length;
    const note = everyone ? settlementNote : `${ready.length} of ${slips.length} people`;
    const patch: Partial<Omit<PayrollRun, 'id' | 'month'>> = everyone
      ? { status: 'FINALIZED', finalizedById: actorId, finalizedAt: at, history: [...run.history, { at, byId: actorId, action: 'Finalized', note }] }
      : { history: [...run.history, { at, byId: actorId, action: 'Finalized some', note }] };
    const ok = await this.repo.updateRun(id, ['DRAFT'], patch);
    if (!ok) throw AppError.conflict('This run was already finalized.');
    for (const p of ready) {
      const claimed = p.adjustments.flatMap((a) => (a.source?.type === 'EXPENSE' ? [a.source.claimId] : []));
      if (claimed.length === 0) continue;
      await this.expenses?.putOnPayslip(claimed, { runId: id, month: run.month });
      // Another month still in draft may list the same claim.
      await this.syncExpenses(p.userId);
    }
    await this.mail?.finalized(ready.map((p) => ({ runId: id, userId: p.userId, payslipId: p.id })));
    await this.audit.record({ at, actorId, entity: 'payrollRun', entityId: id, action: 'FINALIZE', before: null, after: { month: run.month, people: ready.map((p) => p.userId), net: ready.reduce((n, p) => n + p.totals.net, 0) }, note });
    if (settlementDay && this.settlement && everyone) {
      const [slip] = ready;
      await this.settlement.completed({
        userId: run.subjectUserId!,
        runId: id,
        revision: run.revision,
        lastWorkingDay: settlementDay,
        actorId,
        encashed: (slip?.adjustments ?? []).flatMap((a) => (a.source?.type === 'EXIT_ENCASH' ? [{ typeCode: a.source.typeCode, days: a.source.days }] : [])),
      });
    }
    return this.detail(id);
  }

  /** An Admin takes one person's finalized payslip back to a draft, with a reason. */
  async reopenPerson(actor: { id: string; role: string }, id: string, userId: string, reason: string): Promise<PayrollRunDetailDto> {
    if (actor.role !== 'ADMIN') throw AppError.forbidden('Only an Admin can reopen a finalized payslip.');
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    if (run.kind === 'SETTLEMENT') {
      if (userId !== run.subjectUserId) throw AppError.badRequest('This settlement belongs to another employee.');
      return this.reopen(actor, id, reason);
    }
    const slip = await this.slipOf(id, userId);
    if (slipStatus(slip, run) === 'PAID') throw AppError.conflict('This payslip is marked paid. Correct it with an adjustment in the next month instead.');
    if (slipStatus(slip, run) !== 'FINALIZED') throw AppError.conflict('This payslip is not finalized.');
    for (const r of (await this.repo.listRuns()).filter((x) => x.kind === 'REGULAR' && x.month > run.month)) {
      if ((await this.repo.payslips(r.id)).some((p) => p.userId === userId && slipFinal(p, r)))
        throw AppError.conflict(`${monthLabel(r.month)} is already finalized for them; correct this month there with an adjustment.`);
    }
    const at = this.clock.now();
    // The others keep their own standing: write it down on each payslip before the run goes back to a draft.
    for (const p of await this.repo.payslips(id)) {
      if (p.userId === userId) await this.repo.savePayslip({ ...p, status: 'DRAFT', finalizedAt: null, finalizedById: null });
      else if (p.status === undefined) await this.repo.savePayslip({ ...p, status: slipStatus(p, run) });
    }
    await this.repo.updateRun(id, ['DRAFT', 'FINALIZED'], { status: 'DRAFT', revision: run.revision + 1, finalizedById: null, finalizedAt: null, history: [...run.history, { at, byId: actor.id, action: `Reopened ${slip.name}`, note: reason }] });
    await this.mail?.reopened(id, [userId]);
    await this.expenses?.takeOffPayslip(id, [userId]);
    await this.audit.record({ at, actorId: actor.id, entity: 'payslip', entityId: slip.id, action: 'REOPEN', before: { status: 'FINALIZED' }, after: { status: 'DRAFT' }, note: reason });
    return this.detail(id);
  }

  async reopen(actor: { id: string; role: string }, id: string, reason: string): Promise<PayrollRunDetailDto> {
    if (actor.role !== 'ADMIN') throw AppError.forbidden('Only an Admin can reopen a finalized payroll.');
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    if (run.status === 'PAID') throw AppError.conflict('This month is marked paid. Correct it with an adjustment in the next month instead.');
    if (run.status !== 'FINALIZED') throw AppError.conflict('This run is not finalized.');
    reason = reason.trim();
    if (reason.length < 5 || reason.length > 300) throw AppError.badRequest('Give a reason of 5 to 300 characters.');
    const slips = await this.repo.payslips(id);
    if (run.kind === 'SETTLEMENT') {
      if (!run.subjectUserId || !this.settlement) throw AppError.conflict('Settlement employee or payout service missing.');
      if (slips.some((p) => p.status === 'PAID' || p.paidOn)) throw AppError.conflict('A paid settlement cannot be reopened.');
    } else {
      // A later regular month may hold arrears worked out from this one.
      const later = (await this.repo.listRuns()).find((r) => r.kind === 'REGULAR' && r.month > run.month && done(r.status));
      if (later) throw AppError.conflict(monthLabel(later.month) + ' is already finalized after it; correct this month there with an adjustment.');
    }
    const at = this.clock.now();
    const updated = await this.repo.updateRun(id, ['FINALIZED'], { status: 'DRAFT', revision: run.revision + 1, finalizedById: null, finalizedAt: null, history: [...run.history, { at, byId: actor.id, action: 'Reopened', note: reason }] });
    if (!updated) throw AppError.conflict('Payroll changed. Refresh and try again.');
    if (run.kind === 'SETTLEMENT') await this.settlement!.reversePayout(run.subjectUserId!, id, run.revision, actor.id);
    for (const p of slips) if (p.status !== undefined) await this.repo.savePayslip({ ...p, status: 'DRAFT', finalizedAt: null, finalizedById: null });
    const reopened = slips.map((p) => p.userId);
    await this.mail?.reopened(id, reopened);
    await this.expenses?.takeOffPayslip(id, reopened);
    await this.audit.record({ at, actorId: actor.id, entity: 'payrollRun', entityId: id, action: 'REOPEN', before: { status: 'FINALIZED' }, after: { status: 'DRAFT' }, note: reason });
    return this.detail(id);
  }

  /** Marks finalized payslips paid: the people given, or everyone finalized and not yet paid. */
  async markPaid(actorId: string, id: string, paidOn: string, reference: string | null, userIds?: string[]): Promise<PayrollRunDetailDto> {
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    const slips = await this.repo.payslips(id);
    const waiting = slips.filter((p) => slipStatus(p, run) === 'FINALIZED' && (!userIds || userIds.includes(p.userId)));
    if (waiting.length === 0) throw AppError.conflict(slips.every((p) => slipStatus(p, run) === 'PAID') ? 'Already marked paid.' : 'Finalize the payslips before marking them paid.');
    const at = this.clock.now();
    for (const p of waiting) await this.repo.savePayslip({ ...p, status: 'PAID', paidOn, paymentRef: reference });
    await this.expenses?.paidWithPayslip(id, waiting.map((p) => p.userId), { on: paidOn, reference, byId: actorId });
    const allPaid = slips.every((p) => slipStatus(p, run) === 'PAID' || waiting.some((w) => w.userId === p.userId));
    if (allPaid && run.status === 'FINALIZED') await this.repo.updateRun(id, ['FINALIZED'], { status: 'PAID', paidOn, paymentRef: reference, history: [...run.history, { at, byId: actorId, action: 'Marked paid', note: reference }] });
    else await this.repo.updateRun(id, [run.status], { history: [...run.history, { at, byId: actorId, action: `Marked paid: ${waiting.length} people`, note: reference }] });
    await this.audit.record({ at, actorId, entity: 'payrollRun', entityId: id, action: 'PAID', before: null, after: { paidOn, reference, people: waiting.map((p) => p.userId) }, note: null });
    return this.detail(id);
  }

  // ---- full and final settlement ----

  /** The settlement payslip: last month's pay to the last working day, leave paid out, gratuity, notice. */
  private async computeSettlement(userId: string, keep: Payslip[]): Promise<{ payslips: Computed[]; skipped: PayrollRun['skipped']; notes: string[] }> {
    const person = (await this.staff.all()).find((s) => s.id === userId);
    const profile = await this.profiles.find(userId);
    if (!person || !profile?.lastWorkingDay || !profile.resignedOn) throw AppError.badRequest('Start their exit first (resignation and last working day).');
    const lwd = profile.lastWorkingDay;
    const month = lwd.slice(0, 7);
    const notes: string[] = [];
    const earlierAll = await this.repo.payslipsForUser(userId);
    const finalized: Payslip[] = [];
    let paidRegular = false;
    for (const e of earlierAll) {
      const run = await this.repo.findRun(e.runId);
      if (run && slipFinal(e, run)) {
        finalized.push(e);
        if (run.kind === 'REGULAR' && e.month === month) paidRegular = true;
      }
    }
    const revs = (await this.revisions.all()).filter((r) => r.userId === userId);
    const days = await this.ledger.personDays(userId, month);
    const out = await this.computeOne(person, month, undefined, profile, revs, finalized, { lastWorkingDay: lwd, days }, { days, overrides: keep[0]?.dayOverrides ?? [], plan: keep[0]?.overtimePlan });
    if ('skip' in out) return { payslips: [], skipped: [{ userId, name: person.name, reason: out.skip }], notes };
    const slip = out.payslip;

    // The last month was already paid in a regular run: only the settlement items remain.
    if (paidRegular) {
      slip.lines = slip.lines.map((l) => ({ ...l, amount: 0, explain: `Paid in the ${month} payroll` }));
      slip.factorExplain = `Salary for ${month} was paid in the regular payroll`;
      // Overtime of that month went with it.
      slip.overtime = null;
      slip.dayRows = [];
      delete slip.dayOverrides;
      slip.adjustments = slip.adjustments.filter((a) => a.source?.type !== 'OVERTIME');
      notes.push(`Salary for ${month} was already paid in the regular payroll; only the settlement items are here.`);
    }

    const end = lastDay(month);
    const who = { employeeId: userId, role: person.role, employmentType: person.employmentType };
    const statutory = (await this.policies.on('statutory.in', end, who)) as IndiaStatutoryConfig;
    const rev = person.role === 'WORKER' ? null : revisionOn(revs, end);
    const sal = rev ? await this.salaryOf(rev) : null;
    // Existing settlement formulas divide monthly gross by 30 and monthly wages by 26.
    // Use the recorded daily rate for one day in either calculation.
    const daily = slip.basis === 'DAILY' ? person.dailyRate : 0;
    const fullGross = daily ? daily * 30 : rev ? rev.breakdown.monthly.gross / 100 : person.fixedSalary;
    const wagesCodes = sal ? sal.components.filter((c) => c.kind === 'EARNING' && c.countsAsWages).map((c) => c.code) : [];
    const wages = daily ? daily * 26 : sal && wagesCodes.length ? wagesCodes.reduce((s, c) => s + (sal.full[c] ?? 0), 0) / 100 : fullGross;
    const auto: PayslipAdjustment[] = [];

    for (const b of (await this.settlement?.exitBalances(userId)) ?? []) {
      if (b.days <= 0 || wages <= 0) continue;
      auto.push({ id: randomUUID(), label: `Leave paid out: ${b.days} days ${b.typeCode}`, kind: 'EARNING', amount: Math.round(((b.days * wages) / 26) * 100), note: `${b.days} × wages ${rupees(wages * 100)} ÷ 26`, auto: true, source: { type: 'EXIT_ENCASH', typeCode: b.typeCode, days: b.days }, byId: null });
    }
    if (profile.joiningDate) {
      const g = gratuity(profile.joiningDate, lwd, wages, statutory.gratuityCap ?? 20_00_000);
      if (g.eligible && g.amount > 0) auto.push({ id: randomUUID(), label: 'Gratuity', kind: 'EARNING', amount: g.amount * 100, note: g.explain, auto: true, source: { type: 'GRATUITY' }, byId: null });
      else notes.push(`No gratuity: ${g.explain}.`);
    } else notes.push('No joining date in the HR profile: gratuity was not worked out.');

    const required = ((await this.policies.on('probation', profile.resignedOn, who)) as { noticeDays: number }).noticeDays;
    const n = noticeShortfall(profile.resignedOn, lwd, required, profile.noticeWaived);
    if (n.short > 0)
      auto.push({ id: randomUUID(), label: `Notice not served: ${n.short} days`, kind: 'DEDUCTION', amount: Math.round(((n.short * fullGross) / 30) * 100), note: `${required} days due, ${n.served} served; ${n.short} × gross ${rupees(fullGross * 100)} ÷ 30`, auto: true, source: { type: 'NOTICE' }, byId: null });
    else if (profile.noticeWaived) notes.push('Notice period waived.');

    const manual = keep[0]?.adjustments.filter((a) => !a.auto) ?? [];
    const payslip = applyTds({ ...slip, adjustments: [...slip.adjustments, ...auto, ...manual] });
    if (lwd > this.today()) notes.push(`The last working day (${lwd}) is still ahead: recalculate after it.`);
    return { payslips: [payslip], skipped: [], notes };
  }

  async createSettlement(actorId: string, userId: string): Promise<PayrollRunDetailDto> {
    const existing = await this.repo.findSettlement(userId);
    if (existing) return this.detail(existing.id);
    const profile = await this.profiles.find(userId);
    if (!profile || !['NOTICE', 'EXITED'].includes(profile.status) || !profile.lastWorkingDay) throw AppError.badRequest('Start their exit first (resignation and last working day).');
    const { payslips, skipped, notes } = await this.computeSettlement(userId, []);
    const at = this.clock.now();
    const run = await this.repo.createRun({
      kind: 'SETTLEMENT',
      subjectUserId: userId,
      month: profile.lastWorkingDay.slice(0, 7),
      status: 'DRAFT',
      revision: 1,
      totals: this.totalsOf(payslips),
      skipped,
      notes,
      createdById: actorId,
      createdAt: at,
      finalizedById: null,
      finalizedAt: null,
      paidOn: null,
      paymentRef: null,
      history: [{ at, byId: actorId, action: 'Settlement started', note: null }],
    });
    await this.repo.replacePayslips(run.id, payslips);
    await this.audit.record({ at, actorId, entity: 'payrollRun', entityId: run.id, action: 'SETTLEMENT', before: null, after: { userId }, note: null });
    return this.detail(run.id);
  }

  async settledEmployees(): Promise<Set<string>> {
    const settled = new Set<string>();
    for (const run of await this.repo.listRuns()) {
      if (run.kind === 'SETTLEMENT' && run.subjectUserId && done(run.status)) settled.add(run.subjectUserId);
    }
    return settled;
  }

  async settlementOf(userId: string): Promise<string | null> {
    return (await this.repo.findSettlement(userId))?.id ?? null;
  }

  // ---- payslips for the person ----

  async myPayslips(userId: string): Promise<MyPayslipsDto> {
    const out: MyPayslipsDto = [];
    for (const p of await this.repo.payslipsForUser(userId)) {
      const run = await this.repo.findRun(p.runId);
      if (run && slipFinal(p, run)) out.push({ id: p.id, month: p.month, status: slipStatus(p, run), net: p.totals.net, gross: p.totals.gross });
    }
    return out.sort((a, b) => b.month.localeCompare(a.month));
  }

  /** One payslip: its person (finalized months only), or whoever manages salaries. */
  async payslip(viewer: { id: string; canViewAll: boolean }, id: string): Promise<PayslipDto> {
    const p = await this.repo.findPayslip(id);
    const run = p ? await this.repo.findRun(p.runId) : null;
    if (!p || !run) throw AppError.notFound('No such payslip.');
    if (!viewer.canViewAll && (p.userId !== viewer.id || !slipFinal(p, run))) throw AppError.notFound('No such payslip.');
    return this.payslipDto(p, slipStatus(p, run));
  }

  // ---- exports ----

  async export(id: string, kind: 'register' | 'bank' | 'ecr' | 'esi' | 'pt' | 'tds'): Promise<{ filename: string; contentType: string; body: string }> {
    const run = await this.repo.findRun(id);
    if (!run) throw AppError.notFound('No such payroll run.');
    const slips = (await this.repo.payslips(id)).sort((a, b) => a.name.localeCompare(b.name));
    const r = (paise: number) => (paise / 100).toFixed(2);
    const csv = (rows: Array<Array<string | number | null>>) => rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
    const base = `payroll-${run.month}`;
    switch (kind) {
      case 'register': {
        const codes: Array<{ code: string; name: string }> = [];
        for (const s of slips) for (const l of s.lines) if (!codes.some((c) => c.code === l.code)) codes.push({ code: l.code, name: l.name });
        const rows: Array<Array<string | number | null>> = [['Employee', 'Code', 'Paid days', 'Loss of pay days', ...codes.map((c) => c.name), 'Overtime hours', 'Overtime pay', 'Adjustments +', 'Adjustments −', 'Gross', 'Deductions', 'Net', 'Employer contributions']];
        for (const s of slips) {
          const adj = (k: 'EARNING' | 'DEDUCTION') => s.adjustments.filter((a) => a.kind === k && a.source?.type !== 'OVERTIME').reduce((t, a) => t + a.amount, 0);
          const ot = s.overtime ? overtimeResult(s.overtime) : null;
          rows.push([s.name, s.employeeCode, s.days.paidDays, s.days.lopDays, ...codes.map((c) => { const l = s.lines.find((x) => x.code === c.code); return l ? r(l.amount) : ''; }), ot && ot.amount > 0 ? hoursText(totalMinutes(ot.effective)) : '', ot && ot.amount > 0 ? r(ot.amount) : '', r(adj('EARNING')), r(adj('DEDUCTION')), r(s.totals.gross), r(s.totals.deductions), r(s.totals.net), r(s.totals.employer)]);
        }
        return { filename: `${base}-register.csv`, contentType: 'text/csv', body: csv(rows) };
      }
      case 'bank':
        return {
          filename: `${base}-bank.csv`,
          contentType: 'text/csv',
          body: csv([['Beneficiary name', 'Account number', 'IFSC', 'Amount', 'Narration'], ...slips.filter((s) => s.totals.net > 0).map((s) => [s.bank.accountName ?? s.name, s.bank.accountNumber ?? 'MISSING', s.bank.ifsc ?? 'MISSING', r(s.totals.net), `Salary ${monthLabel(run.month)}`])]),
        };
      case 'ecr': {
        // EPFO ECR 2.0 text: one member a line, fields joined by #~#.
        const lines = slips
          .filter((s) => s.statutory.epfEmployee > 0)
          .map((s) =>
            [s.ids.uan ?? 'MISSING_UAN', s.name.toUpperCase(), Math.round(s.totals.gross / 100), s.statutory.epfWages, s.statutory.epsWages, s.statutory.epsWages, Math.round(s.statutory.epfEmployee), s.statutory.eps, Math.max(0, s.statutory.epfEmployer - s.statutory.eps), Math.round(s.days.lopDays), 0].join('#~#'),
          );
        return { filename: `${base}-ecr.txt`, contentType: 'text/plain', body: lines.join('\n') + (lines.length ? '\n' : '') };
      }
      case 'esi':
        return {
          filename: `${base}-esi.csv`,
          contentType: 'text/csv',
          body: csv([['IP number', 'Name', 'Days paid', 'Gross wages', 'Employee 0.75%', 'Employer 3.25%'], ...slips.filter((s) => s.statutory.esiEmployee > 0).map((s) => [s.ids.esiNumber ?? 'MISSING', s.name, s.days.paidDays, s.statutory.esiGross.toFixed(2), s.statutory.esiEmployee.toFixed(2), s.statutory.esiEmployer.toFixed(2)])]),
        };
      case 'tds': {
        const tds = (x: Payslip) => x.adjustments.filter((a) => a.source?.type === 'TDS').reduce((t, a) => t + a.amount, 0);
        return {
          filename: `${base}-tds.csv`,
          contentType: 'text/csv',
          body: csv([['PAN', 'Name', 'Taxable salary this month', 'TDS'], ...slips.filter((s) => tds(s) > 0).map((s) => [s.ids.pan ?? 'MISSING', s.name, r(taxableGross(s)), r(tds(s))])]),
        };
      }
      case 'pt':
        return {
          filename: `${base}-professional-tax.csv`,
          contentType: 'text/csv',
          body: csv([['State', 'Name', 'Gross', 'Professional tax'], ...slips.filter((s) => s.statutory.pt > 0).sort((a, b) => (a.workState ?? '').localeCompare(b.workState ?? '')).map((s) => [s.workState ?? 'Default', s.name, r(s.totals.gross), s.statutory.pt.toFixed(2)])]),
        };
    }
  }
}

const NO_OVERTIME: PayslipOvertime = { allowed: false, rule: { mode: 'OFF', standardMinutes: 480 }, ratePerHour: 0, system: NO_MINUTES, paid: NO_MINUTES };

/** What is paid. New payslips store it; old ones: HR's figures, else the punches if the rule paid overtime. */
function overtimeResult(o: PayslipOvertime): { effective: MinutesByKind; amount: number } {
  const effective = o.paid ?? (o.hr ? o.hr.minutes : o.allowed ? o.system : NO_MINUTES);
  if (o.personOff) return { effective, amount: 0 };
  // Payslips of the fixed rate store `ratePerHour`; older ones their hourly pay and multipliers.
  if (o.ratePerHour !== undefined) return { effective, amount: overtimePay(effective, o.ratePerHour / 100) };
  return { effective, amount: overtimePay(effective, (o.hourlyRate ?? 0) / 100, multipliersOf(o.rule)) };
}

const KIND_WORDS = { WORKING_DAY: 'on working days', WEEKLY_OFF: 'on a weekly off', HOLIDAY: 'on holidays' } as const;
const times = (n: number) => `${+n.toFixed(2)}×`;

function dayRowOf(d: PayDay): PayslipDayRow {
  return { date: d.date, status: d.status, inTime: d.inTime, outTime: d.outTime, workedMinutes: d.workedMinutes, overtimeMinutes: d.overtimeMinutes, overtimeSet: d.otSet, paid: d.paid, lop: d.lop, working: d.working, reason: d.reason, edited: d.edited, note: d.note, original: d.original };
}

function overtimeDto(o: PayslipOvertime) {
  const { effective, amount } = overtimeResult(o);
  const m = o.ratePerHour !== undefined ? null : multipliersOf(o.rule);
  const rate = o.ratePerHour ?? o.hourlyRate ?? 0;
  const one = !m || (m.WORKING_DAY === m.WEEKLY_OFF && m.WEEKLY_OFF === m.HOLIDAY);
  const after = `after ${hoursText(o.rule.standardMinutes)} a day, and for every hour on a weekly off or holiday${countWords(o.rule)}`;
  return {
    allowed: o.allowed,
    ruleSummary: o.personOff
      ? 'Overtime is not paid for this person.'
      : o.allowed
        ? m
          ? one
            ? `Overtime is paid at ${times(m.WORKING_DAY)} ${after}.`
            : `Overtime is paid at ${times(m.WORKING_DAY)} on working days, ${times(m.WEEKLY_OFF)} on a weekly off and ${times(m.HOLIDAY)} on holidays, after ${hoursText(o.rule.standardMinutes)} a day.`
          : `Overtime is paid ₹${rate / 100} an hour ${after}.`
        : amount > 0
          ? 'Overtime is off for the company; only the days HR set by hand are paid.'
          : o.designation
            ? `Overtime is not paid for ${o.designation}.`
            : 'Overtime is not paid.',
    standardMinutes: o.rule.standardMinutes,
    ...(o.rule.graceMinutes ? { graceMinutes: o.rule.graceMinutes } : {}),
    ...(o.rule.stepMinutes && o.rule.stepMinutes > 1 ? { stepMinutes: o.rule.stepMinutes } : {}),
    ratePerHour: rate,
    multipliers: m,
    system: o.system,
    hr: o.hr ? { minutes: o.hr.minutes, note: o.hr.note, byName: o.hr.byName, at: o.hr.at.toISOString() } : null,
    effective,
    amount,
    carry: o.carry ?? null,
    duePaid: o.duePaid ?? null,
    dueBefore: o.dueBefore ?? null,
    /** Still due after this payslip. */
    dueAfter: { minutes: (o.dueBefore?.minutes ?? 0) - (o.duePaid?.minutes ?? 0) + (o.carry?.minutes ?? 0), amount: (o.dueBefore?.amount ?? 0) - (o.duePaid?.amount ?? 0) + (o.carry?.amount ?? 0) },
  };
}

/**
 * Turns a payslip's overtime block into its pay line (and replaces the old one), so it can be run
 * again whenever the days change. Overtime is taxed like other earnings and sits outside EPF, ESI
 * and PT, like other one-time amounts.
 */
function applyOvertime<T extends Pick<Payslip, 'overtime' | 'adjustments' | 'warnings'>>(p: T): T {
  const adjustments = p.adjustments.filter((a) => a.source?.type !== 'OVERTIME');
  // Warnings of the old overtime rules (not paid for them, edited, over a limit) are gone with the rules.
  const warnings = p.warnings.filter((w) => !w.code.startsWith('OT_'));
  const o = p.overtime;
  if (!o) return { ...p, adjustments, warnings };
  const { effective, amount } = overtimeResult(o);
  const total = totalMinutes(effective);
  if (amount > 0) {
    const m = o.ratePerHour !== undefined ? null : multipliersOf(o.rule);
    const rate = o.ratePerHour ?? o.hourlyRate ?? 0;
    const one = !m || (m.WORKING_DAY === m.WEEKLY_OFF && m.WEEKLY_OFF === m.HOLIDAY);
    const parts = !m
      ? [hoursText(total)]
      : one
        ? [`${hoursText(total)} at ${times(m.WORKING_DAY)}`]
        : (['WORKING_DAY', 'WEEKLY_OFF', 'HOLIDAY'] as const).filter((k) => effective[k] > 0).map((k) => `${hoursText(effective[k])} ${KIND_WORDS[k]} at ${times(m[k])}`);
    adjustments.push({
      id: randomUUID(),
      label: `Overtime: ${hoursText(total)}`,
      kind: 'EARNING',
      amount,
      note: `${parts.join(', ')}; ₹${(rate / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} an hour${o.hr ? `; set by ${o.hr.byName ?? 'HR'}` : ''}`,
      auto: true,
      source: { type: 'OVERTIME' },
      byId: null,
    });
  }
  if (o.duePaid && o.duePaid.amount > 0) {
    adjustments.push({
      id: randomUUID(),
      label: `Overtime due from earlier months: ${hoursText(o.duePaid.minutes)}`,
      kind: 'EARNING',
      amount: o.duePaid.amount,
      note: 'Overtime held back in earlier months, paid now',
      auto: true,
      source: { type: 'OVERTIME' },
      byId: null,
    });
  }
  return { ...p, adjustments, warnings };
}

/** A claim paid back with salary. */
const expenseLine = (c: ExpenseClaim): PayslipAdjustment => ({
  id: randomUUID(),
  label: `Expense reimbursement: ${c.category.toLowerCase()} on ${c.date}`,
  kind: 'EARNING',
  amount: c.amount,
  note: c.note,
  auto: true,
  source: { type: 'EXPENSE', claimId: c.id },
  byId: null,
});

/** Salary that counts for income tax: earnings and extra pay, less gratuity and leave paid out on exit (exempt) and expenses paid back. */
function taxableGross(p: Pick<Payslip, 'lines' | 'adjustments'>): number {
  const lines = p.lines.filter((l) => l.kind === 'EARNING').reduce((s, l) => s + l.amount, 0);
  const extra = p.adjustments
    .filter((a) => a.kind === 'EARNING' && a.source?.type !== 'GRATUITY' && a.source?.type !== 'EXIT_ENCASH' && a.source?.type !== 'EXPENSE')
    .reduce((s, a) => s + a.amount, 0);
  return lines + extra;
}

/** Works TDS out again from the payslip as it stands now (lines and every other adjustment), then the totals. */
function applyTds<T extends Pick<Payslip, 'month' | 'lines' | 'adjustments' | 'totals' | 'warnings' | 'taxBasis' | 'ids'>>(p: T): T {
  const adjustments = p.adjustments.filter((a) => a.source?.type !== 'TDS');
  const warnings = p.warnings.filter((w) => w.code !== 'NO_PAN');
  const b = p.taxBasis;
  if (b?.cfg.enabled) {
    const r = monthlyTds({
      month: p.month,
      paidSoFar: b.paidSoFar,
      tdsSoFar: b.tdsSoFar,
      thisMonthGross: taxableGross({ lines: p.lines, adjustments }) / 100,
      monthlyGross: b.monthlyGross,
      cfg: b.cfg,
      final: b.final,
    });
    if (r.tds > 0) {
      adjustments.push({ id: randomUUID(), label: 'Income tax (TDS)', kind: 'DEDUCTION', amount: r.tds * 100, note: r.explain, auto: true, source: { type: 'TDS' }, byId: null });
      if (!p.ids.pan) warnings.push({ code: 'NO_PAN', message: 'TDS is taken but there is no PAN in the HR profile (the law asks for 20% without one).' });
    }
  }
  return withTotals(capLoanRecovery({ ...p, adjustments, warnings }));
}

/**
 * Net pay never goes below zero because of a loan or advance: the automatic recovery is cut by the
 * shortfall (last loan first). What is not taken now stays outstanding and is asked for next month.
 * Statutory deductions and anything HR typed are left alone; if those alone go below zero, HR must fix it.
 */
function capLoanRecovery<T extends Pick<Payslip, 'lines' | 'adjustments' | 'totals' | 'warnings'>>(p: T): T {
  let short = -withTotals(p).totals.net;
  if (short <= 0) return p;
  let deferred = 0;
  const adjustments = [...p.adjustments];
  for (let i = adjustments.length - 1; i >= 0 && short > 0; i--) {
    const a = adjustments[i]!;
    if (a.source?.type !== 'LOAN' || !a.auto || a.kind !== 'DEDUCTION') continue;
    const cut = Math.min(a.amount, short);
    short -= cut;
    deferred += cut;
    adjustments[i] = { ...a, amount: a.amount - cut, note: `${a.note ?? ''}${a.note ? '; ' : ''}${rupees(cut)} not taken this month (pay would go below zero), asked for next month`.trim() };
  }
  if (deferred === 0) return p;
  const warnings = [...p.warnings, { code: 'LOAN_DEFERRED', message: `${rupees(deferred)} of loan or advance recovery is carried to next month so pay does not go below zero.` }];
  return { ...p, adjustments: adjustments.filter((a) => !(a.source?.type === 'LOAN' && a.amount === 0)), warnings };
}

/** Totals from the lines and adjustments (adjustments sit outside EPF, ESI and PT). */
function withTotals<T extends Pick<Payslip, 'lines' | 'adjustments' | 'totals' | 'warnings'>>(p: T): T {
  const sum = (k: string) => p.lines.filter((l) => l.kind === k).reduce((s, l) => s + l.amount, 0);
  const adj = (k: string) => p.adjustments.filter((a) => a.kind === k).reduce((s, a) => s + a.amount, 0);
  const gross = sum('EARNING') + adj('EARNING');
  const deductions = sum('DEDUCTION') + adj('DEDUCTION');
  const net = gross - deductions;
  const warnings = p.warnings.filter((w) => w.code !== 'NET_NEGATIVE');
  if (net < 0) warnings.push({ code: 'NET_NEGATIVE', message: 'Deductions are more than the pay.' });
  return { ...p, totals: { gross, deductions, employer: sum('EMPLOYER_CONTRIBUTION'), net }, warnings };
}

/** A CSV cell: quoted when needed, and spreadsheet formulas defused. */
function cell(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
