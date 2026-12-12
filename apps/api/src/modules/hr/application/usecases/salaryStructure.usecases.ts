import type {
  EmployeeSalaryDto,
  ReapplyResultDto,
  SalaryBreakdownDto,
  SalaryPresetDto,
  SalaryPreviewBodyDto,
  SalaryRevisionDto,
  SalaryTemplateDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import {
  applyOverrides,
  computeStructure,
  FormulaError,
  STRUCTURE_PRESETS,
  StructureError,
  validateStructure,
  type ComponentCalc,
  type ComponentDef,
  type IndiaStatutoryConfig,
  type StructureResult,
} from '../../engine/index.js';
import type {
  EmployeeProfileRepositoryPort,
  HrAuditPort,
  PeopleNamesPort,
  SalaryRevision,
  SalaryRevisionRepositoryPort,
  SalaryTemplate,
  SalaryTemplateRepositoryPort,
  StaffDirectoryPort,
  StaffRecord,
} from '../../domain/ports.js';
import type { BusinessClock } from '../services/clock.js';
import type { HrPolicyReader } from './hrSettings.usecases.js';

/**
 * Salary structure: templates of components, each person's dated CTC (a revision with its
 * breakdown frozen), previews, and re-applying a template after its rules change.
 */

/** Engine errors are the caller's mistake: a 400 with the engine's plain words. */
function engine<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof StructureError || e instanceof FormulaError) throw AppError.badRequest(e.message, [{ path: ['components'], message: e.message }]);
    throw e;
  }
}

/** The revision in force on `date`: the latest that started on or before it. */
export function revisionOn<R extends { effectiveFrom: string }>(revisions: R[], date: string): R | null {
  let best: R | null = null;
  for (const r of revisions) if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best;
}

const withOverridden = (r: StructureResult, overridden: string[]): SalaryBreakdownDto => ({
  ...r,
  lines: r.lines.map((l) => ({ ...l, overridden: overridden.includes(l.code) })),
});

/** Statutory values and the state for a person on a date. */
class SalaryContext {
  constructor(
    private readonly policies: HrPolicyReader,
    private readonly profiles: EmployeeProfileRepositoryPort,
  ) {}

  async forPerson(person: StaffRecord, on: string): Promise<{ statutory: IndiaStatutoryConfig; state: string | undefined }> {
    const statutory = (await this.policies.on('statutory.in', on, {
      employeeId: person.id,
      role: person.role,
      employmentType: person.employmentType,
    })) as IndiaStatutoryConfig;
    const profile = await this.profiles.find(person.id);
    return { statutory, state: profile?.workState ?? undefined };
  }

  async org(on: string): Promise<IndiaStatutoryConfig> {
    return (await this.policies.on('statutory.in', on)) as IndiaStatutoryConfig;
  }
}

export class SalaryStructureUseCases {
  private readonly ctx: SalaryContext;

  constructor(
    private readonly templates: SalaryTemplateRepositoryPort,
    private readonly revisions: SalaryRevisionRepositoryPort,
    private readonly staff: StaffDirectoryPort,
    private readonly profiles: EmployeeProfileRepositoryPort,
    policies: HrPolicyReader,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: BusinessClock,
  ) {
    this.ctx = new SalaryContext(policies, profiles);
  }

  private today(): string {
    return this.clock.dateOf(this.clock.now());
  }

  // ---- templates ----

  presets(): SalaryPresetDto[] {
    return STRUCTURE_PRESETS.map((p) => ({ id: p.id, name: p.name, description: p.description, components: p.components }));
  }

  async listTemplates(): Promise<SalaryTemplateDto[]> {
    const [all, revs] = await Promise.all([this.templates.list(), this.revisions.all()]);
    const today = this.today();
    const count = new Map<string, number>();
    const byUser = new Map<string, SalaryRevision[]>();
    for (const r of revs) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    for (const list of byUser.values()) {
      const cur = revisionOn(list, today) ?? list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
      if (cur) count.set(cur.templateId, (count.get(cur.templateId) ?? 0) + 1);
    }
    const names = await this.people.names([...new Set(all.map((t) => t.updatedById).filter((x): x is string => !!x))]);
    return all
      .sort((a, b) => Number(b.active) - Number(a.active) || Number(!!a.personalFor) - Number(!!b.personalFor) || a.name.localeCompare(b.name))
      .map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        components: t.components as SalaryTemplateDto['components'],
        active: t.active,
        personalFor: t.personalFor ?? null,
        employeeCount: count.get(t.id) ?? 0,
        updatedAt: t.updatedAt.toISOString(),
        updatedByName: t.updatedById ? (names.get(t.updatedById) ?? null) : null,
      }));
  }

  async saveTemplate(
    actorId: string,
    id: string | null,
    body: { name: string; description: string | null; components: ComponentDef[]; active: boolean; personalFor?: string | null },
  ): Promise<SalaryTemplateDto> {
    // Codes, references, formulas and cycles. Whether it fits a given CTC is the preview's job.
    engine(() => validateStructure(body.components));

    const clash = await this.templates.findByName(body.name);
    if (clash && clash.id !== id) throw AppError.conflict(`There is already a template called "${body.name}".`);
    const before = id ? await this.templates.find(id) : null;
    if (id && !before) throw AppError.notFound('No such salary template.');

    // A structure made for one person stays theirs: it cannot be turned into a company template or back.
    if (before && (before.personalFor ?? null) !== (body.personalFor ?? null)) throw AppError.badRequest('A structure for one person cannot be turned into a company template.');
    const data = { ...body, personalFor: body.personalFor ?? null, updatedById: actorId, updatedAt: this.clock.now() };
    const saved = id ? await this.templates.update(id, data) : await this.templates.create(data);
    if (!saved) throw AppError.notFound('No such salary template.');
    await this.audit.record({
      at: data.updatedAt,
      actorId,
      entity: 'salaryTemplate',
      entityId: saved.id,
      action: id ? 'UPDATE' : 'CREATE',
      before: before ? { name: before.name, components: before.components, active: before.active } : null,
      after: { name: saved.name, components: saved.components, active: saved.active },
      note: null,
    });
    return (await this.listTemplates()).find((t) => t.id === saved.id)!;
  }

  // ---- previews ----

  async preview(body: SalaryPreviewBodyDto): Promise<SalaryBreakdownDto> {
    let components = body.components as ComponentDef[] | undefined;
    if (body.templateId) {
      const t = await this.templates.find(body.templateId);
      if (!t) throw AppError.notFound('No such salary template.');
      components = t.components;
    }
    const overrides = (body.overrides ?? {}) as Record<string, ComponentCalc>;
    const statutory = await this.ctx.org(body.on ?? this.today());
    const result = engine(() =>
      computeStructure({
        ctcAnnual: body.ctcAnnual,
        components: applyOverrides(components!, overrides),
        statutory,
        context: { state: body.state },
      }),
    );
    return withOverridden(result, Object.keys(overrides));
  }

  // ---- a person's salary ----

  private async person(userId: string): Promise<StaffRecord> {
    const p = await this.staff.one(userId);
    if (!p) throw AppError.notFound('No such staff member.');
    return p;
  }

  private async toDtos(revs: SalaryRevision[]): Promise<SalaryRevisionDto[]> {
    const names = await this.people.names([...new Set(revs.map((r) => r.createdById).filter((x): x is string => !!x))]);
    return revs
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        effectiveFrom: r.effectiveFrom,
        templateId: r.templateId,
        templateName: r.templateName,
        ctcAnnual: r.ctcAnnual,
        overrides: r.overrides as SalaryRevisionDto['overrides'],
        breakdown: withOverridden(r.breakdown, r.breakdown.overridden),
        note: r.note,
        createdAt: r.createdAt.toISOString(),
        createdByName: r.createdById ? (names.get(r.createdById) ?? null) : null,
      }));
  }

  async employeeSalary(viewer: { id: string; canViewAll: boolean }, userId: string): Promise<EmployeeSalaryDto> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    await this.person(userId);
    const revs = await this.revisions.forUser(userId);
    const dtos = await this.toDtos(revs);
    const cur = revisionOn(revs, this.today());
    return { userId, current: cur ? dtos.find((d) => d.id === cur.id)! : null, revisions: dtos };
  }

  /** Works out a revision for a person; throws a 400 when the structure does not fit. */
  private async compute(person: StaffRecord, template: SalaryTemplate, ctcAnnual: number, overrides: Record<string, ComponentCalc>, on: string) {
    const { statutory, state } = await this.ctx.forPerson(person, on);
    const components = engine(() => applyOverrides(template.components, overrides));
    const result = engine(() => computeStructure({ ctcAnnual, components, statutory, context: { state } }));
    return { breakdown: { ...result, overridden: Object.keys(overrides) }, components };
  }

  async setSalary(
    actorId: string,
    userId: string,
    body: { effectiveFrom: string; templateId: string; ctcAnnual: number; overrides: Record<string, ComponentCalc>; note: string | null },
  ): Promise<EmployeeSalaryDto> {
    const person = await this.person(userId);
    const template = await this.templates.find(body.templateId);
    if (!template) throw AppError.notFound('No such salary template.');
    if (!template.active) throw AppError.badRequest('That template is archived; pick an active one.');
    const { breakdown, components } = await this.compute(person, template, body.ctcAnnual, body.overrides, body.effectiveFrom);
    const before = (await this.revisions.forUser(userId)).find((r) => r.effectiveFrom === body.effectiveFrom) ?? null;
    const at = this.clock.now();
    const saved = await this.revisions.upsert({
      userId,
      effectiveFrom: body.effectiveFrom,
      templateId: template.id,
      templateName: template.name,
      ctcAnnual: body.ctcAnnual,
      overrides: body.overrides,
      breakdown,
      components,
      note: body.note,
      createdById: actorId,
      createdAt: at,
    });
    await this.audit.record({
      at,
      actorId,
      entity: 'salary',
      entityId: userId,
      action: before ? 'REPLACE' : 'SET',
      before: before ? { effectiveFrom: before.effectiveFrom, ctcAnnual: before.ctcAnnual, template: before.templateName } : null,
      after: { effectiveFrom: saved.effectiveFrom, ctcAnnual: saved.ctcAnnual, template: saved.templateName, overrides: Object.keys(body.overrides) },
      note: body.note,
    });
    return this.employeeSalary({ id: actorId, canViewAll: true }, userId);
  }

  async removeRevision(actorId: string, userId: string, revisionId: string): Promise<EmployeeSalaryDto> {
    const rev = (await this.revisions.forUser(userId)).find((r) => r.id === revisionId);
    if (!rev || !(await this.revisions.remove(userId, revisionId))) throw AppError.notFound('No such salary change.');
    await this.audit.record({
      at: this.clock.now(),
      actorId,
      entity: 'salary',
      entityId: userId,
      action: 'DELETE',
      before: { effectiveFrom: rev.effectiveFrom, ctcAnnual: rev.ctcAnnual, template: rev.templateName },
      after: null,
      note: null,
    });
    return this.employeeSalary({ id: actorId, canViewAll: true }, userId);
  }

  // ---- re-apply ----

  /**
   * Everyone whose salary in force on `effectiveFrom` uses the template: their CTC and personal
   * rules worked out again with today's template and the statutory values of that date.
   * `dryRun` only reports; otherwise a new revision is saved for each changed person.
   */
  async reapply(actorId: string, templateId: string, body: { effectiveFrom: string; userIds?: string[] | undefined }, dryRun: boolean): Promise<ReapplyResultDto> {
    const template = await this.templates.find(templateId);
    if (!template) throw AppError.notFound('No such salary template.');
    const staff = new Map((await this.staff.all()).map((s) => [s.id, s]));
    const byUser = new Map<string, SalaryRevision[]>();
    for (const r of await this.revisions.all()) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);

    const pick = (r: StructureResult) => ({
      ctc: r.monthly.ctc,
      gross: r.monthly.gross,
      deductions: r.monthly.deductions,
      employer: r.monthly.employer,
      net: r.monthly.net,
    });
    const rows: ReapplyResultDto['rows'] = [];
    const toSave: Array<{ person: StaffRecord; cur: SalaryRevision; breakdown: SalaryRevision['breakdown']; components: ComponentDef[] }> = [];
    for (const [userId, list] of byUser) {
      if (body.userIds && !body.userIds.includes(userId)) continue;
      const cur = revisionOn(list, body.effectiveFrom);
      const person = staff.get(userId);
      if (!cur || cur.templateId !== templateId || !person || !person.active) continue;
      let after: SalaryRevision['breakdown'] | null = null;
      let afterComponents: ComponentDef[] = [];
      let problem: string | null = null;
      try {
        const c = await this.compute(person, template, cur.ctcAnnual, cur.overrides, body.effectiveFrom);
        after = c.breakdown;
        afterComponents = c.components;
      } catch (e) {
        problem = e instanceof AppError ? e.message : 'Could not be worked out';
      }
      const changed = !!after && JSON.stringify(after.lines.map((l) => [l.code, l.monthly])) !== JSON.stringify(cur.breakdown.lines.map((l) => [l.code, l.monthly]));
      rows.push({ userId, name: person.name, ctcAnnual: cur.ctcAnnual, before: pick(cur.breakdown), after: after ? pick(after) : null, problem, changed });
      if (after && changed) toSave.push({ person, cur, breakdown: after, components: afterComponents });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    if (dryRun) return { effectiveFrom: body.effectiveFrom, rows, applied: null };

    const at = this.clock.now();
    for (const { person, cur, breakdown, components } of toSave)
      await this.revisions.upsert({
        userId: person.id,
        effectiveFrom: body.effectiveFrom,
        templateId: template.id,
        templateName: template.name,
        ctcAnnual: cur.ctcAnnual,
        overrides: cur.overrides,
        breakdown,
        components,
        note: `Re-applied ${template.name}`,
        createdById: actorId,
        createdAt: at,
      });
    if (toSave.length)
      await this.audit.record({
        at,
        actorId,
        entity: 'salaryTemplate',
        entityId: template.id,
        action: 'REAPPLY',
        before: null,
        after: { effectiveFrom: body.effectiveFrom, userIds: toSave.map((s) => s.person.id) },
        note: null,
      });
    return { effectiveFrom: body.effectiveFrom, rows, applied: toSave.length };
  }

  /** Everyone's monthly gross (rupees) in force today, as a plain object for the employees list. */
  async currentGross(): Promise<Record<string, number>> {
    return Object.fromEntries(await this.grossOn(this.today()));
  }

  /** Monthly gross in rupees of the salary in force on `date`, per person (for the salary sheet). */
  async grossOn(date: string): Promise<Map<string, number>> {
    const byUser = new Map<string, SalaryRevision[]>();
    for (const r of await this.revisions.all()) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    const out = new Map<string, number>();
    for (const [userId, list] of byUser) {
      const cur = revisionOn(list, date);
      if (cur) out.set(userId, cur.breakdown.monthly.gross / 100);
    }
    return out;
  }
}
