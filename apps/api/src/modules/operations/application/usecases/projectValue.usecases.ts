import type { AddValueEntryBodyDto, ProjectValueDto } from '@vastu/contracts';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { OpsCharge } from '../../domain/ops.entity.js';
import type { ActorRef, ProjectBasics } from '../../domain/ports.js';
import type { ValueEntryRepositoryPort } from '../../domain/valueEntry.port.js';
import { canSeePayment, isMember } from '../services/opsAccess.js';
import type { OpsContext } from './ops.usecases.js';

const mayEdit = (actor: ActorRef) => can(actor.role, 'payments', 'EDIT');

/**
 * The project's value as a history of amounts, with what is received and due. Works from the day
 * the project exists, so it does not wait for production to open.
 */
export class ProjectValueUseCase {
  constructor(
    private readonly c: OpsContext,
    private readonly entries: ValueEntryRepositoryPort,
    private readonly directory: { find(ids: string[]): Promise<Array<{ id: string; name: string }>> },
  ) {}

  async get(actor: ActorRef, projectId: string): Promise<ProjectValueDto> {
    return this.view(actor, await this.load(actor, projectId));
  }

  async add(
    actor: ActorRef,
    projectId: string,
    input: AddValueEntryBodyDto,
  ): Promise<ProjectValueDto> {
    const project = await this.load(actor, projectId);
    if (!mayEdit(actor)) throw AppError.forbidden('Only Accounts or an Admin can change the value.');
    if (input.amount < 0 && !input.note)
      throw AppError.badRequest('Say why the value is going down.');
    const value = (project.value ?? 0) + input.amount;
    if (value < 0) throw AppError.badRequest('The value cannot go below zero.');
    await this.entries.add({
      projectId,
      amount: input.amount,
      on: input.on ?? this.c.today(),
      note: input.note ?? null,
      byId: actor.id,
      at: this.c.now(),
    });
    await this.c.projects.setValue(projectId, value);
    return this.view(actor, { ...project, value });
  }

  private async load(actor: ActorRef, projectId: string): Promise<ProjectBasics> {
    const project = await this.c.projects.basics(projectId);
    const involved = !!project && (mayEdit(actor) || isMember(actor, project) || actor.isLead);
    if (!project || !canSeePayment(actor) || !involved)
      throw AppError.notFound('Project not found.');
    return project;
  }

  private async view(actor: ActorRef, project: ProjectBasics): Promise<ProjectValueDto> {
    const list = await this.entries.list(project.id);
    const record = await this.c.ops.findByProject(project.id);
    const charged: Array<OpsCharge & { removedOn?: string; removedById?: string | null }> = [
      ...(record?.removedCharges ?? []),
      ...(record?.charges ?? []),
    ];
    const ids = [
      ...list.map((e) => e.byId),
      ...charged.flatMap((c) => [c.byId, c.removedById]),
    ].filter((id): id is string => !!id);
    const names = new Map(
      (await this.directory.find([...new Set(ids)])).map((u) => [u.id, u.name]),
    );
    const nameOf = (id: string | null | undefined) => (id ? (names.get(id) ?? null) : null);
    const extras = (record?.charges ?? []).reduce((sum, c) => sum + c.amount, 0);
    const received = (record?.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
    const total = project.value === null ? null : project.value + extras;
    return {
      // What the value held before (or apart from) the entries.
      startingValue:
        project.value === null ? null : project.value - list.reduce((sum, e) => sum + e.amount, 0),
      entries: list.map((e) => ({
        id: e.id,
        amount: e.amount,
        on: e.on,
        note: e.note,
        byName: names.get(e.byId) ?? null,
      })),
      extras,
      charges: charged.map((c) => ({
        todoId: c.todoId,
        title: c.label,
        description: c.description ?? null,
        amount: c.amount,
        on: c.on ?? null,
        byName: nameOf(c.byId),
        removed: c.removedOn ? { on: c.removedOn, byName: nameOf(c.removedById) } : null,
      })),
      total,
      received,
      due: total === null ? null : total - received,
      canEdit: mayEdit(actor),
    };
  }
}
