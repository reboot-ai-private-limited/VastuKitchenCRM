import { randomUUID } from 'node:crypto';
import {
  MAX_MEASUREMENTS,
  type AddMeasurementBodyDto,
  type LeadMeasurementDto,
} from '@vastu/contracts';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, projectTodoFilesFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { isLocked, mayAddMeasurement, mayMarkFinal } from '../../domain/plan.rules.js';
import type {
  ActorRef,
  LeadMeasurement,
  Membership,
  ProjectsGatewayPort,
  UserDirectoryPort,
  TodoRepositoryPort,
} from '../../domain/ports.js';
import type { Measurement, Todo } from '../../domain/todo.entity.js';
import type { TodoAccessService } from '../services/todoAccess.js';
import type { TodoAlerts } from '../services/todoAlerts.js';
import type { TodoPlan } from '../services/todoPlan.js';
import type { TodoView, TodoViewBuilder } from '../services/todoViews.js';
import type { CompleteTodoUseCase, ReopenTodoUseCase } from './todos.usecases.js';

interface Deps {
  access: TodoAccessService;
  todos: TodoRepositoryPort;
  projects: ProjectsGatewayPort;
  directory: UserDirectoryPort;
  storage: StoragePort;
  alerts: TodoAlerts;
  views: TodoViewBuilder;
  plan: TodoPlan;
  complete: CompleteTodoUseCase;
  reopen: ReopenTodoUseCase;
  leadMeasurements?: ((leadId: string) => Promise<LeadMeasurement[]>) | undefined;
  audit?: AuditPublicContract | undefined;
}

type What = 'added' | 'removed' | 'final' | 'unfinal';

/** The measurements on the Measurement to-do: several preliminary ones, at most one final. */
export class MeasurementsUseCase {
  constructor(private readonly d: Deps) {}

  async fromLead(actor: ActorRef, todoId: string): Promise<LeadMeasurementDto[]> {
    const { todo } = await this.d.access.loadTodo(todoId, actor);
    this.assertMeasurementStep(todo);
    const entries = await this.entriesOfLead(todo.projectId);
    const people = new Map(
      (await this.d.directory.find([...new Set(entries.map((e) => e.userId))])).map((u) => [u.id, u.name]),
    );
    return entries.map((e) => ({
      id: e.id,
      note: e.note,
      by: people.get(e.userId) ?? 'Someone',
      at: e.at.toISOString(),
      files: e.files.map((f) => ({
        fileName: f.fileName,
        url:
          f.resourceType === 'video'
            ? this.d.storage.videoUrls(f.publicId).url
            : this.d.storage.fileUrls(f.publicId, 'FILE', {
                resourceType: f.resourceType,
                format: f.fileName.split('.').pop() ?? null,
              }).url,
      })),
    }));
  }

  async add(actor: ActorRef, todoId: string, input: AddMeasurementBodyDto): Promise<TodoView> {
    const { todo, isAdmin, membership } = await this.load(actor, todoId);
    if (!mayAddMeasurement({ ...actor, isAdmin }, todo))
      throw AppError.forbidden('Only the Measurement team, or whoever this is assigned to, adds measurements.');
    const list = todo.measurements ?? [];
    if (list.length >= MAX_MEASUREMENTS)
      throw AppError.conflict(`At most ${MAX_MEASUREMENTS} measurements.`);

    let entry: Pick<Measurement, 'note' | 'files' | 'leadEntryId'>;
    if (input.leadEntryId) {
      if (list.some((m) => m.leadEntryId === input.leadEntryId))
        throw AppError.conflict('That measurement is already here.');
      const found = (await this.entriesOfLead(todo.projectId)).find((e) => e.id === input.leadEntryId);
      if (!found) throw AppError.notFound('Measurement not found on the lead.');
      entry = { note: found.note, files: found.files, leadEntryId: found.id };
    } else {
      const folder = projectTodoFilesFolder(this.d.storage.rootFolder, todo.projectId);
      if (input.files.some((f) => !isInFolder(f.publicId, folder)))
        throw AppError.badRequest('A file does not belong to this project.');
      entry = { note: input.note || null, files: input.files, leadEntryId: null };
    }
    const added: Measurement = {
      id: randomUUID(),
      title: input.title,
      ...entry,
      byId: actor.id,
      at: new Date(),
      final: false,
    };
    const updated = await this.save(todo, [...list, added]);
    await this.log(actor, updated, membership, 'added', added.title);
    return this.view(actor, updated, isAdmin);
  }

  async remove(actor: ActorRef, todoId: string, measurementId: string): Promise<TodoView> {
    const { todo, isAdmin, membership } = await this.load(actor, todoId);
    const target = this.find(todo, measurementId);
    const lead = actor.role === 'MEASUREMENT' && actor.isLead === true;
    if (!isAdmin && !lead && target.byId !== actor.id)
      throw AppError.forbidden('Only whoever added it, the Measurement lead or an Admin can remove it.');
    if (target.final)
      throw AppError.conflict('This is the final measurement. Switch Final off first.');
    const updated = await this.save(todo, todo.measurements!.filter((m) => m.id !== measurementId));
    await this.log(actor, updated, membership, 'removed', target.title);
    return this.view(actor, updated, isAdmin);
  }

  async setFinal(actor: ActorRef, todoId: string, measurementId: string, final: boolean): Promise<TodoView> {
    const { todo, isAdmin, membership } = await this.load(actor, todoId);
    if (!mayMarkFinal({ ...actor, isAdmin }, todo))
      throw AppError.forbidden('Only the Measurement lead, whoever this is assigned to, or an Admin marks it final.');
    const target = this.find(todo, measurementId);
    if (target.final === final) return this.view(actor, todo, isAdmin);
    const changed = todo.completedAt !== null && final;
    const updated = await this.save(
      todo,
      todo.measurements!.map((m) => ({ ...m, final: final && m.id === measurementId })),
    );
    await this.log(actor, updated, membership, final ? 'final' : 'unfinal', target.title);

    if (!final) {
      if (updated.completedAt) return this.d.reopen.execute(actor, todoId);
    } else if (!updated.completedAt) {
      return this.d.complete.execute(actor, todoId);
    } else if (changed) {
      const design = (await this.d.todos.list({ projectId: todo.projectId, status: 'all' })).filter(
        (t) => t.system?.waitsFor.includes(todo.system!.key),
      );
      await this.d.alerts.finalChanged(updated, design.flatMap((t) => t.assigneeIds), actor.id, membership.name);
    }
    return this.view(actor, updated, isAdmin);
  }

  private assertMeasurementStep(todo: Todo): void {
    if (!todo.system?.measurement) throw AppError.conflict('This to-do does not keep measurements.');
  }

  private async load(actor: ActorRef, todoId: string) {
    const access = await this.d.access.loadTodoForChange(todoId, actor);
    this.assertMeasurementStep(access.todo);
    if (isLocked(access.todo)) throw AppError.conflict('This to-do is still waiting for earlier work.');
    if (access.todo.system!.skippedReason)
      throw AppError.conflict('This to-do is marked "Not needed". Reopen it first.');
    return access;
  }

  private find(todo: Todo, measurementId: string): Measurement {
    const found = todo.measurements?.find((m) => m.id === measurementId);
    if (!found) throw AppError.notFound('Measurement not found.');
    return found;
  }

  private async entriesOfLead(projectId: string): Promise<LeadMeasurement[]> {
    const leadId = (await this.d.projects.basics(projectId))?.leadId;
    return leadId && this.d.leadMeasurements ? this.d.leadMeasurements(leadId) : [];
  }

  private async save(todo: Todo, measurements: Measurement[]): Promise<Todo> {
    const updated = await this.d.todos.update(todo.id, { measurements });
    if (!updated) throw AppError.notFound('To-do not found.');
    return updated;
  }

  /** The project chat, the audit log, and Docs (files may have come or gone). */
  private async log(actor: ActorRef, todo: Todo, membership: Membership, what: What, name: string): Promise<void> {
    await this.d.plan.announceFiles(todo, actor.id);
    await this.d.projects.recordActivity(todo.projectId, {
      type: 'TODO_MEASUREMENT',
      actorId: actor.id,
      data: { todoId: todo.id, todoTitle: todo.title, what, name },
    });
    await this.d.audit?.record({
      actor,
      action: `measurement.${what}`,
      entity: 'Measurement',
      entityId: todo.id,
      entityLabel: `${membership.name} · ${name}`,
    });
  }

  private async view(actor: ActorRef, todo: Todo, isAdmin: boolean): Promise<TodoView> {
    return (
      await this.d.views.build([todo], { id: actor.id, role: actor.role, isLead: actor.isLead, isAdmin })
    )[0]!;
  }
}
