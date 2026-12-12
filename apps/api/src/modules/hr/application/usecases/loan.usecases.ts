import type { LoanDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { HrAuditPort, Loan, LoanRepositoryPort, PayrollRepositoryPort, PeopleNamesPort, StaffDirectoryPort } from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

/**
 * Loans and salary advances (ADR-0013, Phase 6). Payroll takes the monthly recovery; what was
 * recovered is read from finalized payslips, so a reopened month never double-counts.
 */
export class LoanUseCases {
  constructor(
    private readonly loans: LoanRepositoryPort,
    private readonly payroll: PayrollRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
  ) {}

  private async toDtos(rows: Loan[]): Promise<LoanDto[]> {
    const staff = new Map((await this.staff.all()).map((s) => [s.id, s.name]));
    const names = await this.people.names([...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))]);
    const out: LoanDto[] = [];
    const byUser = new Map<string, Array<{ month: string; loanId: string; amount: number }>>();
    for (const userId of new Set(rows.map((r) => r.userId))) {
      const recs: Array<{ month: string; loanId: string; amount: number }> = [];
      for (const p of await this.payroll.payslipsForUser(userId)) {
        const run = await this.payroll.findRun(p.runId);
        if (!run || run.status === 'DRAFT') continue;
        for (const a of p.adjustments) if (a.source?.type === 'LOAN') recs.push({ month: p.month, loanId: a.source.loanId, amount: a.amount / 100 });
      }
      byUser.set(userId, recs);
    }
    for (const l of rows) {
      const recoveries = (byUser.get(l.userId) ?? []).filter((r) => r.loanId === l.id).map((r) => ({ month: r.month, amount: r.amount })).sort((a, b) => a.month.localeCompare(b.month));
      const recovered = recoveries.reduce((s, r) => s + r.amount, 0);
      out.push({
        id: l.id,
        userId: l.userId,
        userName: staff.get(l.userId) ?? 'Someone',
        kind: l.kind,
        amount: l.amount,
        issuedOn: l.issuedOn,
        monthlyRecovery: l.monthlyRecovery,
        startMonth: l.startMonth,
        skipMonths: l.skipMonths,
        note: l.note,
        status: l.status,
        closedNote: l.closedNote,
        recovered,
        outstanding: l.status === 'CLOSED' ? 0 : Math.max(0, Math.round((l.amount - recovered) * 100) / 100),
        recoveries,
        createdByName: l.createdById ? (names.get(l.createdById) ?? null) : null,
        createdAt: l.createdAt.toISOString(),
      });
    }
    return out;
  }

  async list(viewer: { id: string; canViewAll: boolean }, filter: { userId?: string | undefined; status?: Loan['status'] | undefined }): Promise<LoanDto[]> {
    const userId = viewer.canViewAll ? filter.userId : viewer.id;
    return this.toDtos(await this.loans.list({ userId, status: filter.status }));
  }

  async create(actorId: string, body: { userId: string; kind: Loan['kind']; amount: number; issuedOn: string; monthlyRecovery: number | null; startMonth: string; note: string | null }): Promise<LoanDto> {
    if (!(await this.staff.all()).some((s) => s.id === body.userId)) throw AppError.notFound('No such staff member.');
    const at = this.clock.now();
    const loan = await this.loans.create({ ...body, skipMonths: [], status: 'ACTIVE', closedNote: null, createdById: actorId, createdAt: at });
    await this.audit.record({ at, actorId, entity: 'loan', entityId: loan.id, action: 'CREATE', before: null, after: body, note: body.note });
    return (await this.toDtos([loan]))[0]!;
  }

  async update(actorId: string, id: string, body: { monthlyRecovery?: number | null | undefined; skipMonths?: string[] | undefined; close?: { note: string } | undefined }): Promise<LoanDto> {
    const loan = await this.loans.find(id);
    if (!loan) throw AppError.notFound('No such loan.');
    if (loan.status === 'CLOSED') throw AppError.conflict('This loan is closed.');
    if (body.monthlyRecovery != null && body.monthlyRecovery > loan.amount) throw AppError.badRequest('The monthly recovery is more than the amount.');
    const patch: Partial<Loan> = {};
    if (body.monthlyRecovery !== undefined) patch.monthlyRecovery = body.monthlyRecovery;
    if (body.skipMonths) patch.skipMonths = [...new Set(body.skipMonths)].sort();
    if (body.close) {
      patch.status = 'CLOSED';
      patch.closedNote = body.close.note;
    }
    const saved = await this.loans.update(id, patch);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'loan', entityId: id, action: body.close ? 'CLOSE' : 'UPDATE', before: { monthlyRecovery: loan.monthlyRecovery, skipMonths: loan.skipMonths }, after: patch, note: body.close?.note ?? null });
    return (await this.toDtos([saved!]))[0]!;
  }
}
