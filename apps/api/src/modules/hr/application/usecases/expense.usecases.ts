import {
  HR_DOCUMENT_FORMATS,
  HR_DOCUMENT_MAX_MB,
  type CreateExpenseBodyDto,
  type ExpenseConfigDto,
  type ExpenseDto,
  type ExpensePayMode,
  type ExpenseStatus,
  type RoleName,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { hrExpensesFolder, isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ExpenseClaim, ExpenseRepositoryPort, HrAuditPort, PeopleNamesPort, StaffDirectoryPort, StaffRecord } from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';

export interface ExpenseViewer {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
  /** Sees everyone's claims (Salary or Leave: view all). */
  canViewAll: boolean;
  /** Decides anyone's claim and adds one for them (Salary or Leave: edit all). */
  canApproveAll: boolean;
  /** Says how a claim is paid, and marks it paid (Salary: edit all). */
  canPayAll: boolean;
}

export interface ExpenseSettings {
  enabled: boolean;
  payWithSalary: boolean;
  /** Rupees; 0 = proof is never required. */
  proofAbove: number;
}

const MB = 1024 * 1024;

/**
 * Expense claims: a person (or HR for them) asks to be paid back, the same people who approve leave
 * decide, and HR pays it separately on any day or lets it go on the next payslip.
 */
export class ExpenseUseCases {
  constructor(
    private readonly repo: ExpenseRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly storage: StoragePort,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
    private readonly settings: () => Promise<ExpenseSettings>,
    /** Keeps draft payslips in step with a change. */
    private readonly changed: (userId: string) => Promise<void>,
  ) {}

  private today() {
    return this.clock.dateOf(this.clock.now());
  }

  async config(viewer: ExpenseViewer): Promise<ExpenseConfigDto> {
    const s = await this.settings();
    return { enabled: s.enabled, proofAbove: s.proofAbove, canAddForOthers: viewer.canApproveAll };
  }

  /** Nobody decides their own claim; else HR, or the lead of the same role (as for leave). */
  private canDecide(viewer: ExpenseViewer, requester: StaffRecord | undefined): boolean {
    if (!requester || viewer.id === requester.id) return false;
    return viewer.canApproveAll || (viewer.isLead === true && viewer.role === requester.role);
  }

  private open(c: ExpenseClaim): boolean {
    return !c.paid && !c.payslip;
  }

  private async toDtos(rows: ExpenseClaim[], viewer: ExpenseViewer): Promise<ExpenseDto[]> {
    const byId = new Map((await this.staff.all()).map((s) => [s.id, s]));
    const names = await this.people.names([...new Set(rows.flatMap((r) => [r.userId, r.createdById, ...(r.decidedById ? [r.decidedById] : [])]))]);
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      name: byId.get(r.userId)?.name ?? names.get(r.userId) ?? 'Someone',
      date: r.date,
      category: r.category,
      amount: r.amount,
      note: r.note,
      proofs: r.proofs.map((p) => {
        const u = this.storage.fileUrls(p.publicId, p.format === 'pdf' ? 'FILE' : 'IMAGE', { format: p.format });
        return { name: p.name, url: u.url, downloadUrl: u.downloadUrl };
      }),
      status: r.status,
      payMode: r.payMode,
      payslipMonth: r.payslip?.month ?? null,
      paid: r.paid ? { via: r.paid.via, on: r.paid.on, reference: r.paid.reference } : null,
      createdByName: names.get(r.createdById) ?? null,
      decidedByName: r.decidedById ? (names.get(r.decidedById) ?? null) : null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
      canDecide: r.status === 'PENDING' && this.canDecide(viewer, byId.get(r.userId)),
      canCancel: this.open(r) && ((viewer.id === r.userId && r.status === 'PENDING') || (viewer.canPayAll && (r.status === 'PENDING' || r.status === 'APPROVED'))),
      canPay: viewer.canPayAll && viewer.id !== r.userId && r.status === 'APPROVED' && this.open(r),
    }));
  }

  private async one(id: string, viewer: ExpenseViewer): Promise<ExpenseDto> {
    return (await this.toDtos([(await this.repo.find(id))!], viewer))[0]!;
  }

  /** `inbox`: what I may decide. `all`: everyone's. */
  async list(viewer: ExpenseViewer, view: 'mine' | 'inbox' | 'all'): Promise<ExpenseDto[]> {
    if (view === 'mine') return this.toDtos(await this.repo.list({ userIds: [viewer.id] }), viewer);
    if (view === 'all') {
      if (!viewer.canViewAll) throw AppError.forbidden();
      return this.toDtos(await this.repo.list({}), viewer);
    }
    const mine = (await this.staff.all()).filter((s) => this.canDecide(viewer, s)).map((s) => s.id);
    return this.toDtos(await this.repo.list({ userIds: mine, statuses: ['PENDING'] }), viewer);
  }

  private async claimant(viewer: ExpenseViewer, userId: string): Promise<StaffRecord> {
    if (userId !== viewer.id && !viewer.canApproveAll) throw AppError.forbidden('Only HR can add a claim for someone else.');
    const person = await this.staff.one(userId);
    if (!person) throw AppError.notFound('No such staff member.');
    return person;
  }

  async ticket(viewer: ExpenseViewer, userId: string = viewer.id): Promise<UploadTicketDto> {
    await this.claimant(viewer, userId);
    return this.storage.signFileUpload(hrExpensesFolder(this.storage.rootFolder, userId));
  }

  async create(viewer: ExpenseViewer, body: CreateExpenseBodyDto): Promise<ExpenseDto> {
    const settings = await this.settings();
    if (!settings.enabled) throw AppError.badRequest('Expense claims are switched off.');
    const userId = body.userId ?? viewer.id;
    const person = await this.claimant(viewer, userId);
    if (body.date > this.today()) throw AppError.badRequest('The date of an expense cannot be in the future.');
    const proofs = body.proofs ?? [];
    const folder = hrExpensesFolder(this.storage.rootFolder, userId);
    for (const p of proofs) {
      if (!isInFolder(p.publicId, folder)) throw AppError.badRequest('This file was not uploaded for this person.');
      if (!(HR_DOCUMENT_FORMATS as readonly string[]).includes(p.format)) throw AppError.badRequest('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).');
      if (p.bytes > HR_DOCUMENT_MAX_MB * MB) throw AppError.badRequest(`Files can be at most ${HR_DOCUMENT_MAX_MB} MB.`);
    }
    if (settings.proofAbove > 0 && body.amount > settings.proofAbove && proofs.length === 0) {
      throw AppError.badRequest(`Add a proof: it is needed above ₹${settings.proofAbove}.`);
    }
    // What HR adds for someone else needs no second approval, as with leave.
    const approved = userId !== viewer.id && viewer.canApproveAll;
    const at = this.clock.now();
    const claim = await this.repo.create({
      userId,
      date: body.date,
      category: body.category,
      amount: Math.round(body.amount * 100),
      note: body.note,
      proofs,
      status: approved ? 'APPROVED' : 'PENDING',
      payMode: settings.payWithSalary ? 'SALARY' : 'SEPARATE',
      payslip: null,
      paid: null,
      createdById: viewer.id,
      createdAt: at,
      decidedById: approved ? viewer.id : null,
      decisionNote: null,
    });
    await this.audit.record({ at, actorId: viewer.id, entity: 'expense', entityId: claim.id, action: 'CREATE', before: null, after: { person: person.name, amount: claim.amount, status: claim.status }, note: claim.note });
    if (approved) await this.changed(userId);
    return this.one(claim.id, viewer);
  }

  private async claim(id: string): Promise<ExpenseClaim> {
    const c = await this.repo.find(id);
    if (!c) throw AppError.notFound('No such claim.');
    return c;
  }

  private async move(viewer: ExpenseViewer, c: ExpenseClaim, from: ExpenseStatus[], patch: Parameters<ExpenseRepositoryPort['change']>[2], action: string, note: string | null = null) {
    if (!(await this.repo.change(c.id, from, patch))) throw AppError.conflict('This claim has changed meanwhile. Reload and look again.');
    await this.audit.record({ at: this.clock.now(), actorId: viewer.id, entity: 'expense', entityId: c.id, action, before: { status: c.status, payMode: c.payMode }, after: patch, note });
    await this.changed(c.userId);
    return this.one(c.id, viewer);
  }

  async decide(viewer: ExpenseViewer, id: string, decision: 'APPROVED' | 'REJECTED', note: string | null): Promise<ExpenseDto> {
    const c = await this.claim(id);
    const requester = (await this.staff.all()).find((s) => s.id === c.userId);
    if (!this.canDecide(viewer, requester)) throw AppError.forbidden('You cannot decide this claim.');
    if (c.status !== 'PENDING') throw AppError.conflict('This claim is already decided.');
    return this.move(viewer, c, ['PENDING'], { status: decision, decidedById: viewer.id, decisionNote: note }, decision, note);
  }

  /** The person: while pending. HR: anything not yet paid or on a finalized payslip. */
  async cancel(viewer: ExpenseViewer, id: string): Promise<ExpenseDto> {
    const c = await this.claim(id);
    const from: ExpenseStatus[] = viewer.canPayAll ? ['PENDING', 'APPROVED'] : ['PENDING'];
    if (c.userId !== viewer.id && !viewer.canPayAll) throw AppError.forbidden();
    if (!from.includes(c.status) || !this.open(c)) throw AppError.conflict('This claim can no longer be cancelled.');
    return this.move(viewer, c, from, { status: 'CANCELLED' }, 'CANCEL');
  }

  private async payable(viewer: ExpenseViewer, id: string): Promise<ExpenseClaim> {
    if (!viewer.canPayAll) throw AppError.forbidden();
    const c = await this.claim(id);
    if (c.userId === viewer.id) throw AppError.forbidden('Someone else has to pay your own claim.');
    if (c.status !== 'APPROVED') throw AppError.conflict('Only an approved claim can be paid.');
    if (c.paid) throw AppError.conflict('This claim is already paid.');
    if (c.payslip) throw AppError.conflict('It is on a finalized payslip. An Admin can reopen that payslip.');
    return c;
  }

  async setPayMode(viewer: ExpenseViewer, id: string, payMode: ExpensePayMode): Promise<ExpenseDto> {
    const c = await this.payable(viewer, id);
    return this.move(viewer, c, ['APPROVED'], { payMode }, 'PAY_MODE');
  }

  /** Paid outside salary: this records it, it moves no money. */
  async pay(viewer: ExpenseViewer, id: string, paidOn: string, reference: string | null): Promise<ExpenseDto> {
    const c = await this.payable(viewer, id);
    if (paidOn > this.today()) throw AppError.badRequest('The payment date cannot be in the future.');
    return this.move(viewer, c, ['APPROVED'], { payMode: 'SEPARATE', paid: { via: 'DIRECT', on: paidOn, reference, byId: viewer.id } }, 'PAID', reference);
  }
}
