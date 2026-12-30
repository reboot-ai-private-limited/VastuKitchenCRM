import { describe, expect, it } from 'vitest';
import type { LedgerDayDto, LedgerSummaryDto } from '@vastu/contracts';
import { HR_POLICIES } from '../../domain/policy.registry.js';
import { payslipOvertimeSchema } from '@vastu/contracts';
import { computeStructure, DEFAULT_OVERTIME_POLICY, INDIA_STATUTORY_DEFAULTS as IN, type OvertimePolicy } from '../../engine/index.js';
import { TEST_STRUCTURES } from '../../engine/testStructures.js';
import type {
  EmployeeProfile,
  HrPolicyRepositoryPort,
  LeaveLedgerRepositoryPort,
  PayrollRepositoryPort,
  PayrollRun,
  PayrollStatus,
  Payslip,
  SalaryRevision,
  SalaryRevisionRepositoryPort,
  Loan,
  OvertimeDecision,
  SettlementHooks,
  StoredPolicyVersion,
  StoredLeaveEntry,
} from '../../domain/ports.js';
import { FakeExpenses, ID, world } from '../testing/fakes.js';
import { HrPolicyReader } from './hrSettings.usecases.js';
import { PayrollUseCases } from './payroll.usecases.js';

class FakePayroll implements PayrollRepositoryPort {
  runs: PayrollRun[] = [];
  slips: Payslip[] = [];
  private seq = 0;
  async listRuns() {
    return structuredClone(this.runs);
  }
  async findRun(id: string) {
    return structuredClone(this.runs.find((r) => r.id === id) ?? null);
  }
  async findRunByMonth(month: string) {
    return structuredClone(this.runs.find((r) => r.month === month && r.kind === 'REGULAR') ?? null);
  }
  async findSettlement(userId: string) {
    return structuredClone(this.runs.find((r) => r.kind === 'SETTLEMENT' && r.subjectUserId === userId) ?? null);
  }
  async createRun(r: Omit<PayrollRun, 'id'>) {
    const run = { ...structuredClone(r), id: `run${++this.seq}` };
    this.runs.push(run);
    return structuredClone(run);
  }
  async updateRun(id: string, from: PayrollStatus[], patch: Partial<PayrollRun>) {
    const r = this.runs.find((x) => x.id === id && from.includes(x.status));
    if (!r) return null;
    Object.assign(r, structuredClone(patch));
    return structuredClone(r);
  }
  async payslips(runId: string) {
    return structuredClone(this.slips.filter((s) => s.runId === runId));
  }
  async replacePayslips(runId: string, ps: Array<Omit<Payslip, 'id' | 'runId'>>) {
    this.slips = this.slips.filter((s) => s.runId !== runId);
    for (const p of ps) this.slips.push({ ...structuredClone(p), runId, id: `ps${++this.seq}` });
  }
  async replaceDrafts(runId: string, keep: string[], ps: Array<Omit<Payslip, 'id' | 'runId'>>) {
    this.slips = this.slips.filter((s) => s.runId !== runId || keep.includes(s.userId));
    for (const p of ps) if (!keep.includes(p.userId)) this.slips.push({ ...structuredClone(p), runId, id: `ps${++this.seq}` });
  }
  async savePayslip(p: Payslip) {
    this.slips = this.slips.map((s) => (s.id === p.id ? structuredClone(p) : s));
  }
  async payslipsForUser(userId: string) {
    return structuredClone(this.slips.filter((s) => s.userId === userId));
  }
  async findPayslip(id: string) {
    return structuredClone(this.slips.find((s) => s.id === id) ?? null);
  }
}

const policyRepoOf = (rows: StoredPolicyVersion[]): HrPolicyRepositoryPort => ({
  list: async (type) => rows.filter((r) => r.type === type),
  listAll: async () => rows,
  upsert: async () => {},
  remove: async () => false,
});
const basic30 = TEST_STRUCTURES['basic-30']!;

function rev(id: string, userId: string, from: string, ctc: number, createdAt = '2026-01-01'): SalaryRevision {
  const breakdown = computeStructure({ ctcAnnual: ctc, components: basic30, statutory: IN });
  return { id, userId, effectiveFrom: from, templateId: 't1', templateName: 'Staff standard', ctcAnnual: ctc, overrides: {}, breakdown: { ...breakdown, overridden: [] }, components: basic30, note: null, createdById: null, createdAt: new Date(createdAt) };
}

const summary = (over: Partial<LedgerSummaryDto> = {}): LedgerSummaryDto => ({
  days: 30, workingDays: 25, present: 25, halfDays: 0, absent: 0, weeklyOffs: 5, holidays: 0, leave: 0, late: 0, lopDays: 0, paidDays: 30, ...over,
});

function setup(now = '2026-12-05T06:00:00Z', extra: { personDays?: LedgerDayDto[]; hooks?: SettlementHooks; loans?: Loan[]; daysByUser?: Map<string, LedgerDayDto[]>; overtime?: unknown } = {}) {
  const w = world(now);
  const policyRows: StoredPolicyVersion[] = [];
  const audits: Array<{ at: Date; actorId: string | null; entityId: string; note: string | null; action: string; entity: string; before: unknown; after: unknown }> = [];
  const repo = new FakePayroll();
  const revisions: SalaryRevision[] = [rev('A', ID.gps, '2026-04-01', 300000)];
  const revRepo: SalaryRevisionRepositoryPort = {
    forUser: async (u) => revisions.filter((r) => r.userId === u),
    all: async () => revisions,
    upsert: async () => {
      throw new Error('unused');
    },
    remove: async () => false,
  };
  const ledgerRows = new Map<string, LedgerSummaryDto>([
    [ID.gps, summary({ present: 20, absent: 5, lopDays: 5, paidDays: 25 })],
    [ID.gps2, summary()],
    [ID.bio, summary({ lopDays: 2.5 })],
    [ID.bio2, summary({ lopDays: 2 })],
  ]);
  const profiles = new Map<string, Partial<EmployeeProfile>>([[ID.gps, { workState: 'WB', uan: '100200300400', bankAccountNumber: '123456789012', bankIfsc: 'HDFC0001234', bankAccountName: 'Ravi' }]]);
  const leave: StoredLeaveEntry[] = [];
  const leaveRepo: LeaveLedgerRepositoryPort = { forUser: async (u) => leave.filter((e) => e.userId === u), forUsers: async () => leave, add: async (es) => void leave.push(...es) };
  // Bimal: contractual, by the day.
  const bimal = w.directory.rows.find((r) => r.id === ID.bio2)!;
  Object.assign(bimal, { employmentType: 'CONTRACTUAL', payBasis: 'DAILY', dailyRate: 800 });
  // Anil: no salary at all.
  w.directory.rows.find((r) => r.id === ID.gps2)!.fixedSalary = 0;
  const decided = new Map<string, OvertimeDecision>();
  const expenses = new FakeExpenses();
  const uc = new PayrollUseCases(
    repo,
    w.directory,
    { find: async (id) => (profiles.has(id) ? ({ userId: id, ...profiles.get(id) } as EmployeeProfile) : null), all: async () => [], findByCode: async () => null, save: async () => {}, remove: async () => {} },
    revRepo,
    { list: async () => [], find: async () => null, create: async () => { throw new Error(''); }, update: async () => null, findByName: async () => null },
    { forMonth: async (month) => ({ month, rows: [...ledgerRows].map(([userId, s]) => ({ userId, name: userId, summary: s })) }), personDays: async (u) => extra.daysByUser?.get(u) ?? extra.personDays ?? [], daysOfMonth: async () => extra.daysByUser ?? new Map(), overtimeSheet: async (month) => ({ month, rows: [] }), overtimeOf: async (_v, u, month) => ({ userId: u, month, allowed: (profiles.get(u) as { overtime?: { type?: string } } | undefined)?.overtime?.type !== 'NONE' }) as never },
    new HrPolicyReader(policyRepoOf(policyRows), HR_POLICIES),
    leaveRepo,
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async (e) => void audits.push(e), list: async (f) => audits.filter((a) => (!f.entity || a.entity === f.entity) && (!f.entityId || a.entityId === f.entityId)).map((a, i) => ({ id: String(i), ...a })).reverse() },
    w.clock,
    async () => ({ name: 'Vastu Kitchen', address: 'Siliguri' }),
    extra.hooks ?? null,
    extra.loans ? { list: async (f) => extra.loans!.filter((l) => l.userId === f.userId && (!f.status || l.status === f.status)), find: async () => null, create: async () => { throw new Error(''); }, update: async () => null } : null,
    {
      forMonth: async (m) => [...decided.values()].filter((d) => d.month === m),
      find: async (u, m) => decided.get(`${u}|${m}`) ?? null,
      save: async (d) => void decided.set(`${d.userId}|${d.month}`, d),
    },
    null,
    expenses,
  );
  return { expenses, w, uc, decided, repo, revisions, ledgerRows, leave, profiles, policyRows, audits };
}
const slip = (d: Awaited<ReturnType<PayrollUseCases['detail']>>, userId: string) => d.payslips.find((p) => p.userId === userId)!;
const line = (p: { lines: Array<{ code: string; amount: number }> }, code: string) => p.lines.find((l) => l.code === code)!.amount / 100;

describe('working out a month', () => {
  it('pays workers by day with explicit off-day choices and no double counting', async () => {
    const rows = ['PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'PRESENT', 'FUTURE'].map((status, i) => ({
      date: '2026-11-0' + (i + 1), status, paid: 1, working: i < 3, holiday: null, workedMinutes: null,
    } as LedgerDayDto));
    const { w, uc, profiles } = setup(undefined, { daysByUser: new Map([[ID.bio2, rows]]) });
    w.directory.rows.find((p) => p.id === ID.bio2)!.role = 'WORKER';
    profiles.set(ID.bio2, { paidWeeklyOffs: false, paidHolidays: true, overtime: { type: 'CUSTOM', ratePerHour: 100 } });
    const run = await uc.create(ID.hr, '2026-11');
    expect(line(slip(run, ID.bio2), 'WAGES')).toBe(2800);
    expect(slip(run, ID.bio2).days.paidDays).toBe(3.5);
    profiles.get(ID.bio2)!.paidWeeklyOffs = true;
    expect(line(slip(await uc.recalculate(ID.hr, run.id), ID.bio2), 'WAGES')).toBe(3600);
  });
  it('a CTC is prorated by loss of pay, with EPF and PT on what is paid', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const ravi = slip(d, ID.gps);
    expect(ravi).toMatchObject({ basis: 'STRUCTURE', templateName: 'Staff standard', factorExplain: '20 of 25 days paid (5 loss of pay)' });
    expect(line(ravi, 'BASIC')).toBe(6000);
    expect(line(ravi, 'EPF')).toBe(792);
    expect(ravi.totals.gross).toBe(2_000_100);
    expect(ravi.warnings).toEqual([]);
  });

  it('no CTC: the fixed salary, prorated, with a warning', async () => {
    const { uc } = setup();
    const rita = slip(await uc.create(ID.hr, '2026-11'), ID.bio);
    expect(rita).toMatchObject({ basis: 'FIXED' });
    expect(line(rita, 'SALARY')).toBe(22500); // 25,000 × 22.5/25
    expect(rita.warnings.map((w) => w.code)).toEqual(['NO_CTC', 'NO_BANK']);
  });

  it('contractual by the day: rate × working days paid', async () => {
    const { uc } = setup();
    const bimal = slip(await uc.create(ID.hr, '2026-11'), ID.bio2);
    expect(bimal).toMatchObject({ basis: 'DAILY' });
    expect(line(bimal, 'WAGES')).toBe(18400); // 23 × 800
  });

  it('people without any salary are listed, not paid; the inactive and the owner are left out', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    expect(d.skipped).toEqual([{ userId: ID.gps2, name: 'Anil', reason: 'No salary set (no CTC and no fixed salary)' }]);
    expect(d.payslips.map((p) => p.name)).toEqual(['Bimal', 'Ravi', 'Rita']);
    expect(d.totals.people).toBe(3);
  });

  it('one run per month, never a future month; a running month gets a note', async () => {
    const { uc } = setup();
    await uc.create(ID.hr, '2026-11');
    await expect(uc.create(ID.hr, '2026-11')).rejects.toThrow('already a payroll run');
    await expect(uc.create(ID.hr, '2027-01')).rejects.toThrow('not started');
    expect((await uc.create(ID.hr, '2026-12')).notes[0]).toContain('not over yet');
  });
});

describe('adjustments and the lifecycle', () => {
  it('one-time earnings and deductions move the totals; finalizing locks everything', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const before = slip(d, ID.gps).totals.net;
    let after = await uc.addAdjustment(ID.hr, d.id, ID.gps, { label: 'Diwali bonus', kind: 'EARNING', amount: 2000, note: null });
    expect(slip(after, ID.gps).totals.net).toBe(before + 200_000);
    after = await uc.addAdjustment(ID.hr, d.id, ID.gps, { label: 'Advance recovery', kind: 'DEDUCTION', amount: 500, note: 'Oct advance' });
    expect(slip(after, ID.gps).totals.net).toBe(before + 150_000);
    expect(after.totals.net).toBe(after.payslips.reduce((s, p) => s + p.totals.net, 0));

    // Recalculating keeps adjustments made by hand.
    const again = await uc.recalculate(ID.hr, d.id);
    expect(slip(again, ID.gps).adjustments.map((a) => a.label)).toEqual(['Diwali bonus', 'Advance recovery']);
    const bonusId = slip(again, ID.gps).adjustments[0]!.id;
    expect(slip(await uc.removeAdjustment(ID.hr, d.id, ID.gps, bonusId), ID.gps).totals.net).toBe(before - 50_000);

    expect(await uc.isLocked('2026-11')).toBe(false);
    await uc.finalize(ID.hr, d.id);
    expect(await uc.isLocked('2026-11')).toBe(true);
    await expect(uc.recalculate(ID.hr, d.id)).rejects.toThrow('finalized');
    await expect(uc.addAdjustment(ID.hr, d.id, ID.gps, { label: 'x x', kind: 'EARNING', amount: 1, note: null })).rejects.toThrow('finalized');
  });

  it('staff see their payslip only once finalized', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const id = slip(d, ID.gps).id;
    expect(await uc.myPayslips(ID.gps)).toEqual([]);
    await expect(uc.payslip({ id: ID.gps, canViewAll: false }, id)).rejects.toThrow('No such payslip');
    await uc.finalize(ID.hr, d.id);
    expect(await uc.myPayslips(ID.gps)).toMatchObject([{ id, month: '2026-11', status: 'FINALIZED' }]);
    const mine = await uc.payslip({ id: ID.gps, canViewAll: false }, id);
    expect(mine.bank).toEqual({ accountName: 'Ravi', accountLast4: '9012', ifsc: 'HDFC0001234' });
    await expect(uc.payslip({ id: ID.gps2, canViewAll: false }, id)).rejects.toThrow('No such payslip');
  });

  it('reopen: Admin only, with a reason, not once paid or after a later month', async () => {
    const { uc } = setup();
    const oct = await uc.create(ID.hr, '2026-10');
    await uc.finalize(ID.hr, oct.id);
    await expect(uc.reopen({ id: ID.hr, role: 'HR' }, oct.id, 'Wrong days')).rejects.toThrow('Only an Admin');
    const re = await uc.reopen({ id: ID.admin, role: 'ADMIN' }, oct.id, 'Wrong days for Rita');
    expect(re).toMatchObject({ status: 'DRAFT', revision: 2 });
    expect(re.history.map((h) => h.action)).toEqual(['Created', 'Finalized', 'Reopened']);
    await uc.finalize(ID.hr, oct.id);
    const nov = await uc.create(ID.hr, '2026-11');
    await uc.finalize(ID.hr, nov.id);
    await expect(uc.reopen({ id: ID.admin, role: 'ADMIN' }, oct.id, 'Again please')).rejects.toThrow('already finalized after it');
    await uc.markPaid(ID.hr, nov.id, '2026-12-07', 'NEFT batch 42');
    await expect(uc.reopen({ id: ID.admin, role: 'ADMIN' }, nov.id, 'Too late?')).rejects.toThrow('marked paid');
    await expect(uc.markPaid(ID.hr, nov.id, '2026-12-07', null)).rejects.toThrow('Already');
  });
});

describe('back pay and leave paid out', () => {
  it('a raise dated into a month already paid becomes arrears, once', async () => {
    const { uc, revisions } = setup();
    const oct = await uc.create(ID.hr, '2026-10');
    await uc.finalize(ID.hr, oct.id);
    const octGross = slip(oct, ID.gps).totals.gross;
    // A raise to 3.6 lakh is entered in November, dated 1 October.
    revisions.push(rev('B', ID.gps, '2026-10-01', 360000, '2026-11-15'));
    const nov = await uc.create(ID.hr, '2026-11');
    const arrears = slip(nov, ID.gps).adjustments;
    expect(arrears).toHaveLength(1);
    expect(arrears[0]).toMatchObject({ label: 'Arrears for Oct 2026', kind: 'EARNING', auto: true });
    // October with the same 20/25 days on the new salary (+₹5,000 a month × 0.8), minus what was paid;
    // each part is rounded to the rupee, so allow a rupee either way.
    expect(Math.abs(arrears[0]!.amount - 400_000)).toBeLessThanOrEqual(100);
    expect(octGross).toBe(2_000_100);
    await expect(uc.removeAdjustment(ID.hr, nov.id, ID.gps, arrears[0]!.id)).rejects.toThrow('come from the records');
    await uc.finalize(ID.hr, nov.id);
    const dec = await uc.create(ID.hr, '2026-12');
    expect(slip(dec, ID.gps).adjustments).toEqual([]);
  });

  it('leave paid out at a year end is added once: days × wages ÷ 26', async () => {
    const { uc, leave } = setup();
    leave.push({ userId: ID.gps, typeCode: 'EL', date: '2026-10-31', kind: 'ENCASH', days: -5, key: 'YE:2026-27', note: '', byId: null, at: new Date() });
    const nov = await uc.create(ID.hr, '2026-11');
    const a = slip(nov, ID.gps).adjustments[0]!;
    expect(a).toMatchObject({ label: 'Leave paid out: 5 days EL', auto: true });
    expect(a.amount).toBe(Math.round(((5 * 8250) / 26) * 100)); // wages = Basic 7,500 + FDA 750
    await uc.finalize(ID.hr, nov.id);
    expect(slip(await uc.create(ID.hr, '2026-12'), ID.gps).adjustments).toEqual([]);
  });
});

describe('exports', () => {
  it('bank file, register and EPF ECR', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const bank = await uc.export(d.id, 'bank');
    expect(bank.filename).toBe('payroll-2026-11-bank.csv');
    expect(bank.body.split('\r\n')[0]).toBe('Beneficiary name,Account number,IFSC,Amount,Narration');
    expect(bank.body).toContain('Ravi,123456789012,HDFC0001234,');
    expect(bank.body).toContain('Rita,MISSING,MISSING,22500.00,Salary Nov 2026');
    const ecr = await uc.export(d.id, 'ecr');
    // UAN#~#NAME#~#GROSS#~#EPF wages#~#EPS wages#~#EDLI wages#~#EE#~#EPS#~#ER diff#~#NCP#~#refund
    expect(ecr.body.trim()).toBe('100200300400#~#RAVI#~#20001#~#6600#~#6600#~#6600#~#792#~#550#~#242#~#5#~#0');
    const reg = await uc.export(d.id, 'register');
    const header = reg.body.split('\r\n')[0]!;
    expect(header.startsWith('Employee,Code,Paid days,Loss of pay days,')).toBe(true);
    expect(header).toContain('Basic');
    expect(header).toContain('Daily wages');
    expect(header.endsWith('Gross,Deductions,Net,Employer contributions')).toBe(true);
  });
});

describe('full and final settlement', () => {
  /** November 2026 for someone leaving on the 20th: present until then, absent after. */
  const novDays = (lwd: string): LedgerDayDto[] =>
    Array.from({ length: 30 }, (_, i) => {
      const date = `2026-11-${String(i + 1).padStart(2, '0')}`;
      const sunday = [1, 8, 15, 22, 29].includes(i + 1);
      const after = date > lwd;
      return {
        date,
        status: sunday ? 'WEEKLY_OFF' : after ? 'ABSENT' : 'PRESENT',
        paid: sunday || !after ? 1 : 0,
        lop: !sunday && after ? 1 : 0,
        working: !sunday,
        late: false,
        workedMinutes: null,
        onOffDay: false,
        holiday: null,
        leaveType: null,
        reason: '',
      } as LedgerDayDto;
    });

  function leaving(opts: { waived?: boolean } = {}) {
    const completed: unknown[] = [];
    const reversed: unknown[] = [];
    const hooks: SettlementHooks = {
      reversePayout: async (...args) => void reversed.push(args),
      exitBalances: async () => [{ typeCode: 'EL', name: 'Earned leave', days: 10 }],
      completed: async (i) => void completed.push(i),
    };
    const t = setup('2026-12-05T06:00:00Z', { personDays: novDays('2026-11-20'), hooks });
    t.profiles.set(ID.gps, {
      ...t.profiles.get(ID.gps),
      joiningDate: '2021-04-01',
      confirmedOn: '2021-10-01',
      status: 'NOTICE',
      resignedOn: '2026-11-01',
      lastWorkingDay: '2026-11-20',
      noticeWaived: opts.waived ?? false,
    });
    return { ...t, completed, reversed };
  }

  it('settles daily workers from actual rows through exit, including half days and paid offs', async () => {
    const rows = novDays('2026-11-30');
    Object.assign(rows[2]!, { status: 'HALF_DAY', paid: 0.5, lop: 0.5 });
    const { uc, profiles, w } = setup(undefined, { personDays: rows });
    Object.assign(w.directory.rows.find((p) => p.id === ID.gps)!, {
      role: 'WORKER', active: false, employmentType: 'CONTRACTUAL', payBasis: 'DAILY', dailyRate: 700,
    });
    profiles.set(ID.gps, { joiningDate: '2026-11-02', status: 'EXITED', resignedOn: '2026-11-02',
      lastWorkingDay: '2026-11-20', noticeWaived: true, paidWeeklyOffs: true, paidHolidays: false,
      overtime: { type: 'CUSTOM', ratePerHour: 100 } });
    const settlement = await uc.createSettlement(ID.hr, ID.gps);
    expect(line(slip(settlement, ID.gps), 'WAGES')).toBe(18.5 * 700);
    expect((await uc.finalize(ID.hr, settlement.id)).status).toBe('FINALIZED');
  });

  it('prorates the monthly worker settlement and uses daily rates for daily leave payouts', async () => {
    const t = leaving({ waived: true });
    const worker = t.w.directory.rows.find((p) => p.id === ID.gps)!;
    Object.assign(worker, { role: 'WORKER', employmentType: 'CONTRACTUAL', payBasis: 'MONTHLY', fixedSalary: 18000 });
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), paidWeeklyOffs: false, paidHolidays: false, overtime: { type: 'CUSTOM', ratePerHour: 100 } });
    const settlement = await t.uc.createSettlement(ID.hr, ID.gps);
    expect(line(slip(settlement, ID.gps), 'PAY')).toBe(18000 * 17 / 25);
    Object.assign(worker, { payBasis: 'DAILY', dailyRate: 700 });
    const daily = slip(await t.uc.recalculate(ID.hr, settlement.id), ID.gps);
    expect(line(daily, 'WAGES')).toBe(17 * 700);
    expect(daily.adjustments.find((x) => x.label.startsWith('Leave paid out'))?.amount).toBe(700000);
  });

  it('rejects premature and empty settlements before changing payroll or completing exit', async () => {
    const { uc, repo, profiles, completed } = leaving();
    const draft = await uc.createSettlement(ID.hr, ID.gps);
    const original = profiles.get(ID.gps);
    profiles.set(ID.gps, { ...original, lastWorkingDay: '2026-12-05' });
    await expect(uc.finalize(ID.hr, draft.id, [ID.gps])).rejects.toThrow('after the last working day');
    profiles.set(ID.gps, original!);
    repo.slips = [];
    await expect(uc.finalize(ID.hr, draft.id)).rejects.toThrow('one valid payslip');
    expect((await repo.findRun(draft.id))?.status).toBe('DRAFT');
    expect(completed).toHaveLength(0);
  });

  it('records a mandatory reason when the settlement nets to zero', async () => {
    const { uc, repo } = leaving();
    const draft = await uc.createSettlement(ID.hr, ID.gps);
    repo.slips[0]!.totals.net = 0;
    await expect(uc.finalize(ID.hr, draft.id, undefined, '   ')).rejects.toThrow('reason');
    const result = await uc.finalize(ID.hr, draft.id, [ID.gps], '  Already paid  ');
    expect(result.history.at(-1)?.note).toBe('Already paid');
  });

  it('starts settlement after automatic exit and clears the reminder on finalization', async () => {
    const { uc, profiles } = leaving();
    profiles.set(ID.gps, { ...profiles.get(ID.gps), status: 'EXITED' });
    const draft = await uc.createSettlement(ID.hr, ID.gps);
    expect(await uc.settledEmployees()).not.toContain(ID.gps);
    await uc.finalize(ID.hr, draft.id);
    expect(await uc.settledEmployees()).toContain(ID.gps);
  });

  it('regular payroll leaves them out from their last month', async () => {
    const { uc } = leaving();
    const nov = await uc.create(ID.hr, '2026-11');
    expect(nov.payslips.some((p) => p.userId === ID.gps)).toBe(false);
    expect(nov.skipped).toContainEqual({ userId: ID.gps, name: 'Ravi', reason: 'Leaving on 2026-11-20: paid in their final settlement' });
    expect((await uc.create(ID.hr, '2026-10')).payslips.some((p) => p.userId === ID.gps)).toBe(true);
  });

  it('pays to the last working day, leave on exit, gratuity; recovers notice not served', async () => {
    const { uc } = leaving();
    const s = await uc.createSettlement(ID.hr, ID.gps);
    expect(s).toMatchObject({ kind: 'SETTLEMENT', subject: { userId: ID.gps, name: 'Ravi' }, month: '2026-11' });
    const p = s.payslips[0]!;
    // 25 working days; 8 after the 20th → 17 paid.
    expect(p.factorExplain).toBe('17 of 25 days paid (8 loss of pay)');
    expect(line(p, 'BASIC')).toBe(5100); // 7,500 × 0.68
    const adj = Object.fromEntries(p.adjustments.map((a) => [a.label, a.amount / 100]));
    expect(adj['Leave paid out: 10 days EL']).toBeCloseTo(3173.08, 2); // 10 × 8,250 ÷ 26
    expect(adj['Gratuity']).toBe(28558); // 15/26 × 8,250 × 6 years (5 y 233 d rounds up)
    expect(adj['Notice not served: 10 days']).toBeCloseTo(8333.33, 2); // 30 due, 20 served; 10 × 25,000 ÷ 30
    expect(p.warnings.map((w) => w.code)).toContain('LAST_MONTH');
    // Opening it again returns the same run.
    expect((await uc.createSettlement(ID.hr, ID.gps)).id).toBe(s.id);
  });

  it('waived notice costs nothing', async () => {
    const { uc } = leaving({ waived: true });
    const p = (await uc.createSettlement(ID.hr, ID.gps)).payslips[0]!;
    expect(p.adjustments.some((a) => a.label.startsWith('Notice'))).toBe(false);
  });

  it('only admins can reopen unpaid settlements with history and a fresh payout revision', async () => {
    const { uc, completed, reversed, audits, leave } = leaving();
    const s = await uc.createSettlement(ID.hr, ID.gps);
    await uc.finalize(ID.hr, s.id);
    expect(completed).toEqual([{ userId: ID.gps, runId: s.id, revision: 1, lastWorkingDay: '2026-11-20', actorId: ID.hr, encashed: [{ typeCode: 'EL', days: 10 }] }]);
    const admin = { id: ID.admin, role: 'ADMIN' };
    await expect(uc.reopen({ id: ID.hr, role: 'HR' }, s.id, 'Correct leave')).rejects.toThrow('Admin');
    await expect(uc.reopen(admin, s.id, '  ')).rejects.toThrow('reason');
    const draft = await uc.reopen(admin, s.id, 'Correct leave');
    expect(draft.status).toBe('DRAFT');
    expect(draft.history.at(-1)).toMatchObject({ action: 'Reopened', note: 'Correct leave' });
    expect(audits.at(-1)).toMatchObject({ actorId: ID.admin, action: 'REOPEN', note: 'Correct leave' });
    expect(reversed).toEqual([[ID.gps, s.id, 1, ID.admin]]);
    expect(await uc.settledEmployees()).not.toContain(ID.gps);
    leave.push({ userId: ID.gps, typeCode: 'EL', date: '2026-11-20', kind: 'ENCASH', days: -10, key: 'EXIT:' + s.id, note: '', byId: null, at: new Date() });
    const recalculated = await uc.recalculate(ID.hr, s.id);
    expect(recalculated.totals.net).toBe(s.totals.net);
    await uc.finalize(ID.hr, s.id);
    expect(completed.at(-1)).toMatchObject({ revision: 2 });
    await uc.markPaid(ID.hr, s.id, '2026-12-05', null);
    await expect(uc.reopen(admin, s.id, 'Correct again')).rejects.toThrow('paid');
    // A settlement never locks the month for everyone else.
    expect(await uc.isLocked('2026-11')).toBe(false);
  });

  const dayList = (): LedgerDayDto[] => Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, status: 'PRESENT', inTime: '09:00', outTime: '18:00', workedMinutes: 540, overtimeMinutes: 0, paid: 1, lop: 0, working: true, reason: '', edited: false, note: null, original: null, hoursOvertime: 0, rawOvertime: 0, otSet: false, kind: 'WORKING_DAY' }) as never);

  it('a draft made before day rows were kept gets them when opened', async () => {
    const { uc, repo } = setup('2026-12-05T06:00:00Z', { personDays: dayList(), daysByUser: new Map([[ID.gps, dayList()]]) });
    const d = await uc.create(ID.hr, '2026-11');
    expect(slip(d, ID.gps).dayRows.length).toBeGreaterThan(0);
    // Strip the rows the way an old draft would be stored.
    repo.slips = repo.slips.map((p) => {
      const { dayRows: _drop, ...rest } = p;
      return rest as typeof p;
    });
    const again = await uc.detail(d.id);
    expect(slip(again, ID.gps).dayRows.length).toBeGreaterThan(0);
    const one = await uc.refreshPerson(ID.hr, d.id, ID.gps);
    expect(slip(one, ID.gps).dayRows.length).toBeGreaterThan(0);
  });
  it('needs an exit first', async () => {
    const { uc } = setup();
    await expect(uc.createSettlement(ID.hr, ID.bio)).rejects.toThrow('Start their exit first');
  });
});

describe('loans and advances', () => {
  const loan = (over: Partial<Loan> = {}): Loan => ({
    id: 'L1', userId: ID.gps, kind: 'ADVANCE', amount: 5000, issuedOn: '2026-09-20', monthlyRecovery: 2000, startMonth: '2026-10', skipMonths: [], note: null, status: 'ACTIVE', closedNote: null, createdById: null, createdAt: new Date(), ...over,
  });

  it('recovers the monthly amount until it is paid back, skipping paused months', async () => {
    const { uc } = setup('2027-01-05T06:00:00Z', { loans: [loan({ skipMonths: ['2026-11'] })] });
    const rec = (d: Awaited<ReturnType<PayrollUseCases['detail']>>) => slip(d, ID.gps).adjustments.filter((a) => a.label === 'Advance recovery').map((a) => a.amount / 100);
    const sep = await uc.create(ID.hr, '2026-09');
    expect(rec(sep)).toEqual([]); // before its start month
    const oct = await uc.create(ID.hr, '2026-10');
    expect(rec(oct)).toEqual([2000]);
    await uc.finalize(ID.hr, oct.id);
    const nov = await uc.create(ID.hr, '2026-11');
    expect(rec(nov)).toEqual([]); // paused
    await uc.finalize(ID.hr, nov.id);
    const dec = await uc.create(ID.hr, '2026-12');
    expect(rec(dec)).toEqual([2000]);
    expect(slip(dec, ID.gps).adjustments.find((a) => a.label === 'Advance recovery')!.note).toContain('₹1,000 left after this');
    await uc.finalize(ID.hr, dec.id);
    expect(rec(await uc.create(ID.hr, '2027-01'))).toEqual([1000]); // the rest
  });

  it('cuts the recovery rather than let pay go below zero, and asks for the rest next month', async () => {
    const huge = loan({ amount: 900_000, monthlyRecovery: 800_000, startMonth: '2026-10' });
    const { uc } = setup('2027-01-05T06:00:00Z', { loans: [huge] });
    const oct = await uc.create(ID.hr, '2026-10');
    const p = slip(oct, ID.gps);
    expect(p.totals.net).toBeGreaterThanOrEqual(0);
    expect(p.warnings.map((w) => w.code)).toContain('LOAN_DEFERRED');
    const taken = p.adjustments.filter((a) => a.label === 'Advance recovery').reduce((n, a) => n + a.amount, 0);
    expect(taken).toBeLessThan(800_000 * 100);
    await uc.finalize(ID.hr, oct.id);
    // The part not taken is still outstanding next month.
    const nov = await uc.create(ID.hr, '2026-11');
    const next = slip(nov, ID.gps).adjustments.find((a) => a.label === 'Advance recovery')!;
    expect(next.note).toContain('left after this');
  });

  it('with no monthly amount takes everything owed, or what the pay allows, and the rest stays owed', async () => {
    const { uc } = setup('2027-01-05T06:00:00Z', { loans: [loan({ amount: 5000, monthlyRecovery: null })] });
    const oct = await uc.create(ID.hr, '2026-10');
    const a = slip(oct, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!;
    expect(a.amount / 100).toBe(5000);
    expect(a.loan?.balance).toBe(500_000);
    const big = setup('2027-01-05T06:00:00Z', { loans: [loan({ amount: 900_000, monthlyRecovery: null })] });
    const p = slip(await big.uc.create(ID.hr, '2026-10'), ID.gps);
    expect(p.totals.net).toBeGreaterThanOrEqual(0);
    expect(p.adjustments.find((x) => x.label === 'Advance recovery')!.amount).toBeLessThan(900_000 * 100);
  });

  it('HR can take less this month; it survives a recalculation and the rest is asked next month', async () => {
    const { uc } = setup('2027-01-05T06:00:00Z', { loans: [loan({ amount: 5000, monthlyRecovery: 2000 })] });
    const oct = await uc.create(ID.hr, '2026-10');
    const a = slip(oct, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!;
    const edited = await uc.setLoanRecovery(ID.hr, oct.id, ID.gps, a.id, { amount: 500, note: 'asked to wait' });
    expect(slip(edited, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!.amount).toBe(50_000);
    const again = await uc.recalculate(ID.hr, oct.id);
    expect(slip(again, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!.amount).toBe(50_000);
    const fresh = slip(again, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!;
    await expect(uc.setLoanRecovery(ID.hr, oct.id, ID.gps, fresh.id, { amount: 6000, note: null })).rejects.toThrow('Only');
    await uc.finalize(ID.hr, oct.id);
    const nov = await uc.create(ID.hr, '2026-11');
    expect(slip(nov, ID.gps).adjustments.find((x) => x.label === 'Advance recovery')!.loan?.balance).toBe(450_000);
  });

  it('closed loans are not recovered', async () => {
    const { uc } = setup('2026-12-05T06:00:00Z', { loans: [loan({ status: 'CLOSED' })] });
    expect(slip(await uc.create(ID.hr, '2026-11'), ID.gps).adjustments).toEqual([]);
  });
});

describe('income tax (TDS)', () => {
  it('takes the projected year’s tax over the months left; contractual staff and small salaries pay none', async () => {
    const { uc, revisions } = setup('2026-12-05T06:00:00Z');
    revisions.length = 0;
    revisions.push(rev('BIG', ID.gps, '2026-04-01', 2_100_000)); // ₹1.75 lakh a month
    const nov = await uc.create(ID.hr, '2026-11');
    const ravi = slip(nov, ID.gps);
    const tds = ravi.adjustments.find((a) => a.label === 'Income tax (TDS)')!;
    expect(tds.amount).toBeGreaterThan(0);
    expect(tds.note).toContain('over 5 months');
    expect(ravi.warnings.map((w) => w.code)).toContain('NO_PAN');
    expect(slip(nov, ID.bio2).adjustments).toEqual([]); // contractual, by the day
    expect(slip(nov, ID.bio).adjustments).toEqual([]); // ₹25,000 a month: under the rebate
  });

  it('a bonus raises this month’s TDS, removing it brings it back', async () => {
    const { uc, revisions } = setup('2026-12-05T06:00:00Z');
    revisions.length = 0;
    revisions.push(rev('BIG', ID.gps, '2026-04-01', 2_100_000));
    const nov = await uc.create(ID.hr, '2026-11');
    const tdsOf = (d: Awaited<ReturnType<PayrollUseCases['detail']>>) => slip(d, ID.gps).adjustments.find((a) => a.label === 'Income tax (TDS)')!.amount;
    const before = tdsOf(nov);
    const withBonus = await uc.addAdjustment(ID.hr, nov.id, ID.gps, { label: 'Bonus', kind: 'EARNING', amount: 100000, note: null });
    expect(tdsOf(withBonus)).toBeGreaterThan(before);
    const bonus = slip(withBonus, ID.gps).adjustments.find((a) => a.label === 'Bonus')!;
    expect(tdsOf(await uc.removeAdjustment(ID.hr, nov.id, ID.gps, bonus.id))).toBe(before);
  });
});

describe('overtime and the day table', () => {
  const day = (date: string, workedMinutes: number | null, over: Partial<LedgerDayDto> = {}): LedgerDayDto => {
    const worked = workedMinutes !== null;
    return { date, status: worked ? 'PRESENT' : 'ABSENT', paid: worked ? 1 : 0, lop: worked ? 0 : 1, working: true, late: false, leftEarly: false, inTime: worked ? '10:00' : null, outTime: worked ? '18:00' : null, workedMinutes, onOffDay: false, holiday: null, leaveType: null, reason: '', ...over } as LedgerDayDto;
  };
  const sunday = (date: string, workedMinutes: number | null = null): LedgerDayDto =>
    day(date, workedMinutes, { status: workedMinutes ? 'PRESENT' : 'WEEKLY_OFF', paid: 1, lop: 0, working: false, onOffDay: !!workedMinutes, inTime: workedMinutes ? '10:00' : null, outTime: workedMinutes ? '14:00' : null });
  /**
   * Ravi's November: 25 working days, absent on the 9th to 13th (5 days of loss of pay), three
   * 10-hour days (2nd to 4th) and a 4-hour Sunday (the 8th). Everything else is a plain 8 hours.
   */
  const november = (): LedgerDayDto[] =>
    Array.from({ length: 30 }, (_, i) => {
      const n = i + 1;
      const date = `2026-11-${String(n).padStart(2, '0')}`;
      if ([1, 15, 22, 29].includes(n)) return sunday(date);
      if (n === 8) return sunday(date, 240);
      if (n >= 9 && n <= 13) return day(date, null);
      return day(date, n >= 2 && n <= 4 ? 600 : 480);
    });
  const raviDays = () => new Map<string, LedgerDayDto[]>([[ID.gps, november()]]);
  const policy = (over: Partial<OvertimePolicy>): StoredPolicyVersion => ({
    type: 'overtime',
    scope: { level: 'ORG', ref: null },
    effectiveFrom: '2026-01-01',
    payload: { ...DEFAULT_OVERTIME_POLICY, ...over },
    note: null,
    changedById: null,
    changedAt: new Date(),
  });
  const PAY = { mode: 'PAY' as const, ratePerHour: 100 };
  const otLine = (s: ReturnType<typeof slip>) => s.adjustments.find((a) => a.label.startsWith('Overtime'));
  const row = (s: ReturnType<typeof slip>, date: string) => s.dayRows.find((r) => r.date === date)!;
  const start = (rules: Partial<OvertimePolicy> | null = PAY) => {
    const t = setup('2026-12-05T06:00:00Z', { daysByUser: raviDays() });
    if (rules) t.policyRows.push(policy(rules));
    return t;
  };

  it('uses a worker’s fixed monthly amount and manual hourly rate even with a prior CTC', async () => {
    const t = start(null);
    Object.assign(t.w.directory.rows.find((p) => p.id === ID.gps)!, {
      role: 'WORKER', attendanceType: 'BIOMETRIC', employmentType: 'CONTRACTUAL', payBasis: 'MONTHLY', fixedSalary: 18000,
    });
    const run = await t.uc.create(ID.hr, '2026-11');
    expect(run.skipped.some((p) => p.userId === ID.gps && p.reason.includes('hourly'))).toBe(true);
    t.profiles.set(ID.gps, { overtime: { type: 'CUSTOM', ratePerHour: 100 } });
    const worker = slip(await t.uc.recalculate(ID.hr, run.id), ID.gps);
    expect(worker.isWorker).toBe(true);
    expect(worker.overtime?.amount).toBe(100000);
    expect(worker.totals.gross).toBe(1900000);
  });

  it('is off by default: the hours are in the table, nothing is paid', async () => {
    const { uc } = start(null);
    const ravi = slip(await uc.create(ID.hr, '2026-11'), ID.gps);
    expect(otLine(ravi)).toBeUndefined();
    expect(ravi.overtime).toMatchObject({ allowed: false, system: { WORKING_DAY: 360, WEEKLY_OFF: 240, HOLIDAY: 0 }, amount: 0, ruleSummary: 'Overtime is not paid.' });
    expect(ravi.dayRows).toHaveLength(30);
    expect(row(ravi, '2026-11-02')).toMatchObject({ status: 'PRESENT', inTime: '10:00', outTime: '18:00', workedMinutes: 600, overtimeMinutes: 120, edited: false });
  });

  it('paid a fixed rate an hour: working-day hours beyond 8 and every hour of the Sunday', async () => {
    const { uc } = start();
    const ravi = slip(await uc.create(ID.hr, '2026-11'), ID.gps);
    // 6 h beyond the day on working days + 4 h on the Sunday = 10 h × ₹100 = ₹1,000.
    expect(otLine(ravi)).toMatchObject({ label: 'Overtime: 10h', kind: 'EARNING', amount: 100000, auto: true });
    expect(ravi.overtime).toMatchObject({ allowed: true, ratePerHour: 10000, amount: 100000, multipliers: null, effective: { WORKING_DAY: 360, WEEKLY_OFF: 240, HOLIDAY: 0 } });
    expect(ravi.totals.gross).toBe(2_000_100 + 100_000); // 20/25 days paid, plus overtime
    expect(ravi.warnings.map((w) => w.code)).not.toContain('OT_NOT_ALLOWED');
  });

  it('holds overtime back as due, and pays it with a later month', async () => {
    const { uc } = start();
    const nov = await uc.create(ID.hr, '2026-11');
    // 10 h earned; HR holds 4 h back: 6 h (₹600) is paid now, 4 h (₹400) is due.
    const held = slip(await uc.setOvertimePlan(ID.hr, nov.id, ID.gps, { carryMinutes: 240, payDueMinutes: 0 }), ID.gps);
    expect(otLine(held)).toMatchObject({ label: 'Overtime: 6h', amount: 60000 });
    expect(held.overtime).toMatchObject({ amount: 60000, carry: { minutes: 240, amount: 40000 }, dueAfter: { minutes: 240, amount: 40000 } });
    expect((await uc.overtimePayout(ID.gps, '2026-11')).dueMinutes).toBe(240);
    // The choice survives "recalculate".
    expect(slip(await uc.recalculate(ID.hr, nov.id), ID.gps).overtime?.carry).toEqual({ minutes: 240, amount: 40000 });

    // Dues count only once the month is finalized; then the next month sees them and pays 3 h of them.
    await uc.finalize(ID.hr, nov.id);
    const dec = await uc.create(ID.hr, '2026-12');
    const before = slip(dec, ID.gps);
    expect(before.overtime).toMatchObject({ dueBefore: { minutes: 240, amount: 40000 } });
    expect(before.overtime?.duePaid ?? null).toBeNull();
    const paid = slip(await uc.setOvertimePlan(ID.hr, dec.id, ID.gps, { carryMinutes: 0, payDueMinutes: 180 }), ID.gps);
    expect(paid.overtime).toMatchObject({ duePaid: { minutes: 180, amount: 30000 }, dueAfter: { minutes: 60, amount: 10000 } });
    expect(paid.adjustments.find((a) => a.label.startsWith('Overtime due from earlier months'))).toMatchObject({ amount: 30000, kind: 'EARNING' });
  });

  it('HR decides from the Overtime page before the draft exists; payroll follows, and it can be changed until finalized', async () => {
    const t = start();
    const r = await t.uc.decideOvertime(ID.hr, ID.gps, { month: '2026-11', carryMinutes: 240, payDueMinutes: 0 });
    expect(r).toEqual({ saved: true, reason: null });
    const nov = await t.uc.create(ID.hr, '2026-11');
    expect(slip(nov, ID.gps).overtime).toMatchObject({ amount: 60000, carry: { minutes: 240, amount: 40000 } });
    // Turned back on (pay all) while it is a draft: the payslip follows at once.
    await t.uc.decideOvertime(ID.hr, ID.gps, { month: '2026-11', carryMinutes: 0, payDueMinutes: 0 });
    expect((await t.uc.detail(nov.id)).payslips.find((p) => p.userId === ID.gps)!.overtime).toMatchObject({ amount: 100000, carry: null });
    expect((await t.uc.overtimePayout(ID.gps, '2026-11')).status).toBe('DRAFT');
    await t.uc.finalize(ID.hr, nov.id);
    await expect(t.uc.decideOvertime(ID.hr, ID.gps, { month: '2026-11', carryMinutes: 60, payDueMinutes: 0 })).rejects.toThrow('finalized');
  });

  it('in bulk: hold everyone back, then pay them; people their setting does not allow are skipped', async () => {
    const t = start();
    t.profiles.set(ID.gps2, { ...t.profiles.get(ID.gps2), overtime: { type: 'NONE' } });
    const held = await t.uc.decideOvertimeMany(ID.hr, { month: '2026-11', userIds: [ID.gps, ID.gps2], action: 'HOLD_ALL' });
    expect(held.saved).toBe(1);
    expect(held.skipped).toEqual([expect.objectContaining({ userId: ID.gps2, reason: expect.stringContaining('customization') })]);
    const nov = await t.uc.create(ID.hr, '2026-11');
    expect(slip(nov, ID.gps).overtime).toMatchObject({ amount: 0, carry: { minutes: 600, amount: 100000 } });
    await t.uc.decideOvertimeMany(ID.hr, { month: '2026-11', userIds: [ID.gps], action: 'PAY_ALL' });
    expect((await t.uc.detail(nov.id)).payslips.find((p) => p.userId === ID.gps)!.overtime).toMatchObject({ amount: 100000 });
  });

  it('a person set to "no overtime" is never paid; "custom" is paid even when the company rule is off', async () => {
    const t = start(null);
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'CUSTOM', ratePerHour: 200 } });
    const nov = await t.uc.create(ID.hr, '2026-11');
    expect(slip(nov, ID.gps).overtime).toMatchObject({ allowed: true, ratePerHour: 20000, amount: 200000 });
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'NONE' } });
    expect(slip(await t.uc.recalculate(ID.hr, nov.id), ID.gps).overtime).toMatchObject({ allowed: false, amount: 0 });
  });

  it('keeps a history of choices and what each payroll paid or held back', async () => {
    const t = start();
    await t.uc.decideOvertime(ID.hr, ID.gps, { month: '2026-11', carryMinutes: 240, payDueMinutes: 0 });
    const nov = await t.uc.create(ID.hr, '2026-11');
    await t.uc.finalize(ID.hr, nov.id);
    const h = await t.uc.overtimeHistory(ID.gps);
    expect(h.events.map((e) => e.kind).sort()).toEqual(['CHOICE', 'HELD', 'PAID']);
    expect(h.events.find((e) => e.kind === 'PAID')).toMatchObject({ month: '2026-11', detail: '6h · ₹600' });
    expect(h.events.find((e) => e.kind === 'CHOICE')).toMatchObject({ detail: 'hold 4h back' });
  });

  it('a person can have their own rate: 10 h at ₹150', async () => {
    const t = start();
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'CUSTOM', ratePerHour: 150 } });
    const ravi = slip(await t.uc.create(ID.hr, '2026-11'), ID.gps);
    expect(otLine(ravi)).toMatchObject({ label: 'Overtime: 10h', amount: 150000 });
    expect(ravi.overtime).toMatchObject({ allowed: true, ratePerHour: 15000, amount: 150000 });
  });

  it('a person set to company rate is paid the company rate', async () => {
    const t = start();
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'COMPANY' } });
    expect(otLine(slip(await t.uc.create(ID.hr, '2026-11'), ID.gps))).toMatchObject({ amount: 100000 });
  });

  it('overtime "not paid" for a person: nothing is paid, even for a day HR set by hand', async () => {
    const t = start();
    t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'NONE' } });
    const nov = await t.uc.create(ID.hr, '2026-11');
    const ravi = slip(nov, ID.gps);
    expect(otLine(ravi)).toBeUndefined();
    expect(ravi.overtime).toMatchObject({ allowed: false, amount: 0, ruleSummary: 'Overtime is not paid for this person.', system: { WORKING_DAY: 360, WEEKLY_OFF: 240, HOLIDAY: 0 } });
    const edited = slip(await t.uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-05', overtimeMinutes: 180 }] }), ID.gps);
    expect(otLine(edited)).toBeUndefined();
  });

  it('the company rule applies to everyone, whatever their role', async () => {
    const { uc } = start();
    const nov = await uc.create(ID.hr, '2026-11');
    expect(slip(nov, ID.bio).overtime?.allowed).toBe(true);
  });

  describe('editing days by hand', () => {
    it('absent to present with times: loss of pay and overtime are worked out again', async () => {
      const { uc, audits } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      const before = slip(nov, ID.gps);
      expect(before.days).toMatchObject({ lopDays: 5, paidDays: 25 });
      const done = await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-09', status: 'PRESENT', inTime: '09:00', outTime: '19:00', note: 'Was at the Siliguri site' }] });
      const ravi = slip(done, ID.gps);
      expect(ravi.days).toMatchObject({ lopDays: 4, paidDays: 26, present: 22, absent: 4 });
      expect(row(ravi, '2026-11-09')).toMatchObject({ status: 'PRESENT', inTime: '09:00', outTime: '19:00', workedMinutes: 600, overtimeMinutes: 120, paid: 1, lop: 0, edited: true, note: 'Was at the Siliguri site', original: { status: 'ABSENT', overtimeMinutes: 0 } });
      expect(ravi.overtime!.effective.WORKING_DAY).toBe(480); // 2 h more than before
      expect(otLine(ravi)!.amount).toBe(100_000 + 2 * 100 * 100);
      expect(ravi.totals.gross).toBeGreaterThan(before.totals.gross);
      expect(done.totals.net).toBeGreaterThan(nov.totals.net);
      expect(audits.at(-1)).toMatchObject({ action: 'DAYS_SET', entity: 'payslip', before: { edited: 0, lopDays: 5 }, after: { lopDays: 4 } });
    });

    it('present to absent costs a day of pay and its overtime', async () => {
      const { uc } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      const ravi = slip(await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-02', status: 'ABSENT' }] }), ID.gps);
      expect(ravi.days).toMatchObject({ lopDays: 6, paidDays: 24 });
      expect(ravi.overtime!.effective.WORKING_DAY).toBe(240);
      expect(row(ravi, '2026-11-02')).toMatchObject({ status: 'ABSENT', lop: 1, overtimeMinutes: 0 });
    });

    it('a typed overtime figure is not paid while the company rule is off, unless the person is set to Custom', async () => {
      const t = start(null);
      const nov = await t.uc.create(ID.hr, '2026-11');
      expect(otLine(slip(nov, ID.gps))).toBeUndefined();
      const off = slip(await t.uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-05', overtimeMinutes: 180, note: 'Diwali rush' }] }), ID.gps);
      expect(otLine(off)).toBeUndefined();
      expect(row(off, '2026-11-05')).toMatchObject({ overtimeMinutes: 180, edited: true });
      // Allowed for this one person in their customization: paid although the company rule is off.
      t.profiles.set(ID.gps, { ...t.profiles.get(ID.gps), overtime: { type: 'CUSTOM', ratePerHour: 100 } });
      const ravi = slip(await t.uc.recalculate(ID.hr, nov.id), ID.gps);
      expect(ravi.overtime).toMatchObject({ allowed: true });
      expect(otLine(ravi)).toMatchObject({ label: expect.stringContaining('Overtime:') });
      expect(ravi.warnings.map((w) => w.code)).not.toContain('OT_NOT_ALLOWED');
    });

    it('survives recalculation, other adjustments and a second edit replaces the first', async () => {
      const { uc, ledgerRows } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      const edited = await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-09', status: 'PRESENT', inTime: '10:00', outTime: '18:00' }, { date: '2026-11-02', overtimeMinutes: 30 }] });
      await uc.addAdjustment(ID.hr, nov.id, ID.gps, { label: 'Diwali bonus', kind: 'EARNING', amount: 1000, note: null });
      const again = slip(await uc.recalculate(ID.hr, nov.id), ID.gps);
      expect(again.days.lopDays).toBe(4);
      expect(row(again, '2026-11-09')).toMatchObject({ status: 'PRESENT', edited: true });
      expect(row(again, '2026-11-02')).toMatchObject({ overtimeMinutes: 30, edited: true });
      expect(again.adjustments.some((a) => a.label === 'Diwali bonus')).toBe(true);
      expect(again.totals.net).toBe(slip(edited, ID.gps).totals.net + 100_000);
      // The records changing underneath does not undo the edit.
      ledgerRows.set(ID.gps, { ...ledgerRows.get(ID.gps)!, absent: 6 });
      expect(slip(await uc.recalculate(ID.hr, nov.id), ID.gps).days.lopDays).toBe(4);
      // Saving again replaces the edits: an empty list goes back to the records.
      const back = slip(await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [] }), ID.gps);
      expect(back.days.lopDays).toBe(5);
      expect(back.dayRows.some((r) => r.edited)).toBe(false);
      expect(back.overtime!.amount).toBe(100000);
    });

    it('does not touch anyone else’s payslip', async () => {
      const { uc } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      const done = await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-02', status: 'ABSENT' }] });
      expect(slip(done, ID.bio)).toEqual(slip(nov, ID.bio));
    });

    it('rejects a date outside the month, a date twice, and someone whose attendance is not tracked', async () => {
      const { uc } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      await expect(uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-12-01', status: 'ABSENT' }] })).rejects.toThrow('not valid');
      await expect(uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-02', status: 'ABSENT' }, { date: '2026-11-02', overtimeMinutes: 10 }] })).rejects.toThrow('not valid');
      await expect(uc.setDays(ID.hr, nov.id, ID.bio, { overrides: [{ date: '2026-11-02', status: 'ABSENT' }] })).rejects.toThrow('not tracked');
    });

    it('only in a draft: a finalized run is read-only', async () => {
      const { uc, repo } = start();
      const nov = await uc.create(ID.hr, '2026-11');
      await uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-02', overtimeMinutes: 15 }] });
      await uc.finalize(ID.hr, nov.id);
      const stored = JSON.stringify(repo.slips.find((p) => p.userId === ID.gps));
      await expect(uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [{ date: '2026-11-02', status: 'ABSENT' }] })).rejects.toThrow('finalized');
      await expect(uc.setDays(ID.hr, nov.id, ID.gps, { overrides: [] })).rejects.toThrow('finalized');
      expect(JSON.stringify(repo.slips.find((p) => p.userId === ID.gps))).toBe(stored);
    });
  });

  it('overtime is taxed like other earnings', async () => {
    const { uc, revisions, policyRows } = setup('2026-12-05T06:00:00Z', { daysByUser: raviDays() });
    revisions.length = 0;
    revisions.push(rev('BIG', ID.gps, '2026-04-01', 2_100_000));
    const base = slip(await uc.create(ID.hr, '2026-11'), ID.gps).adjustments.find((a) => a.label === 'Income tax (TDS)')!.amount;
    policyRows.push(policy({ ...PAY, ratePerHour: 200 }));
    const nov2 = await uc.recalculate(ID.hr, (await uc.list())[0]!.id);
    expect(slip(nov2, ID.gps).adjustments.find((a) => a.label === 'Income tax (TDS)')!.amount).toBeGreaterThan(base);
  });

  it('payslips finalized under the old rules still read: their stored overtime block is shown as it was', async () => {
    const { uc, repo } = start(null);
    const nov = await uc.create(ID.hr, '2026-11');
    await uc.finalize(ID.hr, nov.id);
    const stored = repo.slips.find((p) => p.userId === ID.gps)!;
    const mins = { WORKING_DAY: 360, WEEKLY_OFF: 240, HOLIDAY: 0 };
    delete stored.dayRows;
    stored.overtime = {
      allowed: true,
      rule: { mode: 'PAY', standardMinutes: 480, multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 }, minMinutesToCount: 30, roundTo: 15, rateBase: 'GROSS', divisorDays: 'WORKING', fixedPerHour: 0, caps: { dayMinutes: null, weekMinutes: null, monthMinutes: 300 } } as never,
      designation: 'Executive',
      hourlyRate: 12500,
      system: mins,
      overDay: [],
      overWeek: [],
      hr: { minutes: { WORKING_DAY: 120, WEEKLY_OFF: 0, HOLIDAY: 0 }, note: 'Only 2h approved', byId: ID.hr, byName: 'Asha', at: new Date('2026-12-01T00:00:00Z') },
    };
    const dto = slip(await uc.detail(nov.id), ID.gps);
    const parsed = payslipOvertimeSchema.parse(dto.overtime);
    expect(parsed).toMatchObject({ allowed: true, multipliers: { WORKING_DAY: 1.5, WEEKLY_OFF: 2, HOLIDAY: 2 }, system: mins, effective: { WORKING_DAY: 120, WEEKLY_OFF: 0, HOLIDAY: 0 }, amount: 37500, hr: { note: 'Only 2h approved', byName: 'Asha' } });
    expect(parsed.ruleSummary).toContain('2×');
    expect(dto.dayRows).toEqual([]);
    // The register export reads it too.
    expect((await uc.export(nov.id, 'register')).body).toContain('375.00');
  });

  it('finalizes people one by one: theirs freezes and shows to them, the rest stay editable', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const mine = slip(d, ID.gps);
    const part = await uc.finalize(ID.hr, d.id, [ID.gps]);
    expect(part.status).toBe('DRAFT');
    expect(slip(part, ID.gps).status).toBe('FINALIZED');
    expect(part.payslips.filter((p) => p.userId !== ID.gps).every((p) => p.status === 'DRAFT')).toBe(true);
    // Their payslip shows to them, and their own month is locked; nobody else's is.
    expect(await uc.myPayslips(ID.gps)).toMatchObject([{ id: mine.id, status: 'FINALIZED' }]);
    expect(await uc.isLocked('2026-11', ID.gps)).toBe(true);
    expect(await uc.isLocked('2026-11', ID.gps2)).toBe(false);
    // Their payslip no longer changes; recalculating leaves it as it was.
    await expect(uc.addAdjustment(ID.hr, d.id, ID.gps, { label: 'Bonus x', kind: 'EARNING', amount: 1, note: null })).rejects.toThrow('finalized');
    const again = await uc.recalculate(ID.hr, d.id);
    expect(slip(again, ID.gps)).toMatchObject({ id: mine.id, status: 'FINALIZED' });
    // The rest can still be worked on, then finalized together: the run follows.
    const other = again.payslips.find((p) => p.userId !== ID.gps);
    if (other) await uc.addAdjustment(ID.hr, d.id, other.userId, { label: 'Bonus y', kind: 'EARNING', amount: 1, note: null });
    expect((await uc.finalize(ID.hr, d.id)).status).toBe('FINALIZED');
  });

  it('will not finalize someone whose net pay is below zero, and says why', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    const net = slip(d, ID.gps).totals.net / 100;
    const bad = await uc.addAdjustment(ID.hr, d.id, ID.gps, { label: 'Big advance', kind: 'DEDUCTION', amount: net + 1000, note: null });
    expect(slip(bad, ID.gps).totals.net).toBeLessThan(0);
    await expect(uc.finalize(ID.hr, d.id, [ID.gps])).rejects.toThrow('below zero');
    // Finalizing everyone who is ready leaves them out.
    const run = await uc.finalize(ID.hr, d.id);
    expect(slip(run, ID.gps).status).toBe('DRAFT');
    expect(run.status).toBe('DRAFT');
  });

  it('an Admin can reopen one person; paying marks only those chosen', async () => {
    const { uc } = setup();
    const d = await uc.create(ID.hr, '2026-11');
    await uc.finalize(ID.hr, d.id);
    const paid = await uc.markPaid(ID.hr, d.id, '2026-12-07', 'NEFT', [ID.gps]);
    expect(slip(paid, ID.gps).status).toBe('PAID');
    expect(paid.status).toBe('FINALIZED');
    await expect(uc.reopenPerson({ id: ID.hr, role: 'HR' }, d.id, ID.gps2, 'Wrong days')).rejects.toThrow('Only an Admin');
    await expect(uc.reopenPerson({ id: ID.admin, role: 'ADMIN' }, d.id, ID.gps, 'Wrong days')).rejects.toThrow('marked paid');
    const other = paid.payslips.find((p) => p.userId !== ID.gps)!;
    const re = await uc.reopenPerson({ id: ID.admin, role: 'ADMIN' }, d.id, other.userId, 'Wrong days for them');
    expect(re.status).toBe('DRAFT');
    expect(re.payslips.find((p) => p.userId === other.userId)!.status).toBe('DRAFT');
    expect(slip(re, ID.gps).status).toBe('PAID');
    expect(await uc.isLocked('2026-11', other.userId)).toBe(false);
  });


});

describe('expense claims on payslips', () => {
  const claim = (userId: string) => ({ userId, date: '2026-11-20', category: 'TRAVEL' as const, amount: 50000, note: 'Site visit', proofs: [], status: 'APPROVED' as const, payMode: 'SALARY' as const, payslip: null, paid: null, createdById: ID.hr, createdAt: new Date('2026-11-20'), decidedById: ID.hr, decisionNote: null });
  const reimbursed = (p: { adjustments: Array<{ source?: unknown; label: string; amount: number }> }) => p.adjustments.filter((a) => a.label.startsWith('Expense'));

  it('is added to the pay, locked on finalize, freed on reopen and paid with the payslip', async () => {
    const t = setup();
    await t.expenses.create(claim(ID.gps));
    const run = await t.uc.create(ID.hr, '2026-11');
    expect(reimbursed(slip(run, ID.gps))).toMatchObject([{ amount: 50000 }]);
    await t.uc.finalize(ID.hr, run.id, [ID.gps]);
    expect(t.expenses.rows[0]!.payslip).toEqual({ runId: run.id, month: '2026-11' });
    await t.uc.reopenPerson({ id: ID.admin, role: 'ADMIN' }, run.id, ID.gps, 'wrong');
    expect(t.expenses.rows[0]!.payslip).toBeNull();
    await t.uc.finalize(ID.hr, run.id, [ID.gps]);
    await t.uc.markPaid(ID.hr, run.id, '2026-12-05', 'NEFT', [ID.gps]);
    expect(t.expenses.rows[0]!.paid).toMatchObject({ via: 'PAYSLIP', on: '2026-12-05' });
  });

  it('leaves a draft payslip when paid separately, and refuses a stale one', async () => {
    const t = setup();
    await t.expenses.create(claim(ID.gps));
    const run = await t.uc.create(ID.hr, '2026-11');
    const before = slip(run, ID.gps).totals.net;
    t.expenses.rows[0]!.payMode = 'SEPARATE';
    await expect(t.uc.finalize(ID.hr, run.id, [ID.gps])).rejects.toThrow('Recalculate first');
    await t.uc.syncExpenses(ID.gps);
    const after = slip(await t.uc.detail(run.id), ID.gps);
    expect(reimbursed(after)).toEqual([]);
    expect(after.totals.net).toBe(before - 50000);
  });
});
