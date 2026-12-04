import type { CreateLetterBodyDto, GeneratedLetterDto, LetterTemplateDto, SaveLetterTemplateBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  EmployeeProfileRepositoryPort,
  GeneratedLetter,
  GeneratedLetterRepositoryPort,
  HrAuditPort,
  LetterTemplateRepositoryPort,
  StaffDirectoryPort,
} from '../../domain/ports.js';

/** The templates every company starts with; HR edits or adds to them. */
export const DEFAULT_LETTER_TEMPLATES: Array<Omit<LetterTemplateDto, 'id' | 'active'>> = [
  {
    name: 'Offer letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

We are pleased to offer you the position of {{designation}} at {{company}}, with effect from {{joining_date}}.

Your terms of employment, salary and benefits will be as discussed and recorded in your salary structure. Please confirm your acceptance by signing a copy of this letter.

We look forward to working with you.`,
  },
  {
    name: 'Appointment letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

With reference to your application and the discussions we have had, we are pleased to appoint you as {{designation}} at {{company}} from {{joining_date}} (employee code {{employee_code}}).

You will report to {{reporting_manager}}. Your employment is subject to the company's policies as updated from time to time.`,
  },
  {
    name: 'Confirmation letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

We are pleased to confirm your services as {{designation}} at {{company}} with effect from {{confirmation_date}}, on successful completion of your probation.

Thank you for your contribution so far.`,
  },
  {
    name: 'Promotion letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

We are pleased to inform you that your designation will change to {{new_designation}} from {{effective_date}}.

Congratulations, and thank you for your work at {{company}}.`,
  },
  {
    name: 'Increment letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

In recognition of your work, your monthly gross salary will be revised to {{new_monthly_gross}} with effect from {{effective_date}}.

All other terms of your employment remain unchanged.`,
  },
  {
    name: 'Contract letter',
    approver: 'HR / Admin',
    body: `Dear {{employee_name}},

This letter confirms your engagement with {{company}} as {{designation}} on a contract basis from {{joining_date}}. The terms of the contract are as agreed and signed separately.`,
  },
  {
    name: 'Experience / relieving letter',
    approver: 'HR / Admin',
    body: `TO WHOMSOEVER IT MAY CONCERN

This is to certify that {{employee_name}} (employee code {{employee_code}}) worked with {{company}} as {{designation}} from {{joining_date}} to {{last_working_day}}.

During this period we found their conduct and work satisfactory. We wish them success in the future.`,
  },
];

export class LetterUseCases {
  constructor(
    private readonly templates: LetterTemplateRepositoryPort,
    private readonly letters: GeneratedLetterRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  /** The first time templates are asked for, the starting set is added. */
  async listTemplates(): Promise<LetterTemplateDto[]> {
    let all = await this.templates.list();
    if (all.length === 0) {
      for (const t of DEFAULT_LETTER_TEMPLATES) await this.templates.create({ ...t, active: true });
      all = await this.templates.list();
    }
    return all;
  }

  private async clash(name: string, exceptId: string | null) {
    const same = (await this.templates.list()).find((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== exceptId);
    if (same) throw AppError.conflict(`There is already a template called ${same.name}.`);
  }

  async createTemplate(actorId: string, input: SaveLetterTemplateBodyDto): Promise<LetterTemplateDto> {
    await this.clash(input.name, null);
    const t = await this.templates.create(input);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'letterTemplate', entityId: t.id, action: 'CREATED', before: null, after: { name: t.name }, note: null });
    return t;
  }

  async updateTemplate(actorId: string, id: string, input: SaveLetterTemplateBodyDto): Promise<LetterTemplateDto> {
    const current = await this.templates.find(id);
    if (!current) throw AppError.notFound('No such template.');
    await this.clash(input.name, id);
    const t = (await this.templates.update(id, input))!;
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'letterTemplate', entityId: id, action: 'UPDATED', before: { name: current.name }, after: { name: t.name }, note: null });
    return t;
  }

  private dto(l: GeneratedLetter): GeneratedLetterDto {
    return { ...l, createdAt: l.createdAt.toISOString(), issuedAt: l.issuedAt ? l.issuedAt.toISOString() : null };
  }

  async list(userId?: string): Promise<GeneratedLetterDto[]> {
    return (await this.letters.list(userId ? { userId } : {})).map((l) => this.dto(l));
  }

  async create(actorId: string, input: CreateLetterBodyDto): Promise<GeneratedLetterDto> {
    const template = await this.templates.find(input.templateId);
    if (!template || !template.active) throw AppError.notFound('That template is not available.');
    const people = await this.staff.all();
    const person = people.find((s) => s.id === input.userId);
    if (!person) throw AppError.notFound('No such employee.');
    const profile = (await this.profiles.all()).find((p) => p.userId === input.userId);
    const now = this.clock.now();
    const issue = input.issue === true;
    const saved = await this.letters.create({
      userId: person.id,
      employeeName: person.name,
      employeeCode: profile?.employeeCode ?? null,
      templateId: template.id,
      templateName: template.name,
      effectiveDate: input.effectiveDate,
      text: input.text,
      status: issue ? 'ISSUED' : 'DRAFT',
      createdAt: now,
      createdByName: people.find((s) => s.id === actorId)?.name ?? null,
      issuedAt: issue ? now : null,
    });
    await this.audit.record({ at: now, actorId, entity: 'letter', entityId: saved.id, action: issue ? 'ISSUED' : 'CREATED', before: null, after: { template: template.name, employee: person.name }, note: null });
    return this.dto(saved);
  }

  /** A draft becomes issued and is then read-only. */
  async issue(actorId: string, id: string): Promise<GeneratedLetterDto> {
    const l = await this.letters.find(id);
    if (!l) throw AppError.notFound('No such letter.');
    if (l.status === 'ISSUED') throw AppError.conflict('This letter is already issued.');
    const now = this.clock.now();
    const saved = (await this.letters.update(id, { status: 'ISSUED', issuedAt: now }))!;
    await this.audit.record({ at: now, actorId, entity: 'letter', entityId: id, action: 'ISSUED', before: { status: 'DRAFT' }, after: { status: 'ISSUED' }, note: null });
    return this.dto(saved);
  }

  /** Only a draft can be thrown away; an issued letter stays on record. */
  async remove(actorId: string, id: string): Promise<void> {
    const l = await this.letters.find(id);
    if (!l) throw AppError.notFound('No such letter.');
    if (l.status === 'ISSUED') throw AppError.conflict('An issued letter cannot be deleted. Issue a new one instead.');
    await this.letters.remove(id);
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'letter', entityId: id, action: 'DELETED', before: { template: l.templateName, employee: l.employeeName }, after: null, note: null });
  }
}
