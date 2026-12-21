import type { MasterTodoDto } from '@vastu/contracts';
import { expandWaits, statusesFor } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { addDays } from '@/shared/time/businessDate.js';
import {
  DESIGN_KEY,
  downstreamOf,
  hasWork,
  isLocked,
  pendingFor,
} from '../../domain/plan.rules.js';
import type {
  ActorRef,
  BusinessToday,
  ProductionPort,
  ProjectBasics,
  ProjectsGatewayPort,
  TodoFilesChange,
  TodoListRepositoryPort,
  TodoMasterRepositoryPort,
  TodoRepositoryPort,
  UserDirectoryPort,
} from '../../domain/ports.js';
import type { SystemTodo, Todo } from '../../domain/todo.entity.js';
import type { TodoAlerts } from './todoAlerts.js';

/** Has the share of the order value this to-do asks for been received? */
function paymentReached(
  state: { paid: number; orderValue: number | null },
  percent: number | null | undefined,
): boolean {
  if (!state.orderValue) return false;
  return state.paid * 100 >= state.orderValue * (percent ?? 100);
}

export const PLAN_LIST_NAME = 'Project plan';

const systemOf = (m: MasterTodoDto, waitsFor: string[]): SystemTodo => ({
  key: m.key,
  team: m.team,
  waitsFor,
  stage: m.stage ?? null,
  boq: m.boq ?? false,
  measurement: m.measurement ?? false,
  autoFrom: m.autoFrom ?? null,
  dueFrom: m.dueFrom,
  dueDays: m.dueDays,
  assign: m.assign,
  personId: m.personId,
  needsFile: m.needsFile,
  highImpact: m.highImpact,
  money: m.money,
  paymentPercent: m.money ? (m.paymentPercent ?? 100) : null,
  clearedReason: null,
  keepInDocs: m.keepInDocs ?? true,
  statuses: statusesFor(m.key, m.statuses),
  status: null,
  openedAt: null,
  overrideReason: null,
  skippedReason: null,
  checkAgain: false,
});

/** Gives projects their locked to-dos and opens or re-locks them as the work moves. */
export class TodoPlan {
  constructor(
    private readonly master: TodoMasterRepositoryPort,
    private readonly todos: TodoRepositoryPort,
    private readonly lists: TodoListRepositoryPort,
    private readonly projects: ProjectsGatewayPort,
    private readonly directory: UserDirectoryPort,
    private readonly alerts: TodoAlerts,
    private readonly today: BusinessToday,
    private readonly now: () => Date = () => new Date(),
    private readonly production?: ProductionPort,
    private readonly filesChanged?: (change: TodoFilesChange) => Promise<void>,
    /** Is every product of the project's BOQ ready? Null: no BOQ to judge by. */
    private readonly boqReady?: (projectId: string) => Promise<boolean | null>,
  ) {}

  private all(projectId: string): Promise<Todo[]> {
    return this.todos.list({ projectId, status: 'all' });
  }

  /** Adds the master to-dos a project does not have yet. Safe to repeat. */
  async addTo(projectId: string, byId: string, adopting = false, only?: string[]): Promise<void> {
    const project = await this.projects.basics(projectId);
    if (!project || project.stage === 'CLOSED') return;
    const { items } = await this.master.get(project.projectTypeId ?? undefined);
    const have = new Set((await this.all(projectId)).map((t) => t.system?.key));
    const waits = expandWaits(items);
    const missing = items.filter((i) => !have.has(i.key) && (!only || only.includes(i.key)));
    if (missing.length === 0) return;
    if (!adopting && (await this.production?.state(projectId))?.inProduction)
      throw AppError.conflict(
        'This project is already running in Production. Use "Move to to-dos" instead.',
      );

    const list =
      (await this.lists.listByProject(projectId, true)).find((l) => l.name === PLAN_LIST_NAME) ??
      (await this.lists.create({ projectId, name: PLAN_LIST_NAME, createdById: byId }));
    const start = this.today(this.now());
    for (const item of missing) {
      await this.todos.create({
        projectId,
        listId: list.id,
        title: item.title,
        notes: null,
        images: [],
        assigneeIds: [],
        notifyOnDoneIds: [],
        dueOn:
          item.dueFrom === 'START' && item.dueDays !== null ? addDays(start, item.dueDays) : null,
        createdById: byId,
        system: systemOf(item, waits.get(item.key) ?? [...item.waitsFor]),
      });
    }
    if (!adopting) await this.sync(projectId);
  }

  /** The "new project" hook: the whole list if switched on, else just measurement and design. */
  async onProjectCreated(projectId: string, byId: string): Promise<void> {
    const project = await this.projects.basics(projectId);
    const { autoCreate, items } = await this.master.get(project?.projectTypeId ?? undefined);
    const always = [DESIGN_KEY, ...items.filter((i) => i.measurement).map((i) => i.key)];
    await this.addTo(projectId, byId, false, autoCreate ? undefined : always);
  }

  /** Opens every to-do that has nothing left to wait for, and staffs open ones that have nobody. */
  async sync(projectId: string): Promise<void> {
    const project = await this.projects.basics(projectId);
    if (!project) return;
    let all = await this.all(projectId);
    if (!all.some((t) => t.system)) return;
    if (project.stage !== 'CLOSED') {
      if (await this.settle(project, all)) all = await this.all(projectId);
    }
    // Before opening anything: clearing payment is what lets Dispatch onto the project.
    await this.mirror(projectId, all);
    if (project.stage === 'CLOSED') return;
    // Mirroring may have just added people to the project.
    const team = (await this.projects.basics(projectId)) ?? project;
    await this.welcome(project, team);
    for (const todo of all) {
      const system = todo.system;
      if (!system || todo.completedAt) continue;
      const waiting = pendingFor(todo, all).length > 0;
      if (isLocked(todo)) {
        if (!waiting) await this.open(todo, team);
      } else if (system.checkAgain && !waiting) {
        await this.todos.update(todo.id, { system: { ...system, checkAgain: false } });
      } else if (
        (system.assign === 'TEAM' || system.assign === 'LEAD') &&
        todo.assigneeIds.length === 0
      ) {
        // The department was put on the project (or got a head) after this opened.
        const { assigneeIds, tell, inactiveLead } = await this.people(system, team);
        if (assigneeIds.length > 0) {
          await this.todos.update(todo.id, { assigneeIds });
          await this.alerts.opened(todo, tell, team.name);
          if (inactiveLead) await this.tellLeadInactive(todo, inactiveLead, team.name);
        }
      }
    }
  }

  /**
   * The to-dos that finish by themselves: the design once approved, and payments once enough money
   * is in (which reopen if a receipt is removed). Says whether anything changed.
   */
  private async settle(project: ProjectBasics, all: Todo[]): Promise<boolean> {
    let changed = false;
    const designTodo = all.find((t) => t.system?.key === DESIGN_KEY);
    const notNeeded = !!designTodo?.system?.skippedReason;
    if (designTodo && notNeeded !== (project.designStage === 'NOT_NEEDED'))
      await this.projects.setDesignNotNeeded(project.id, notNeeded);
    if (project.designStage === 'APPROVED') {
      const design = all.find((t) => t.system?.key === DESIGN_KEY && !t.completedAt);
      if (design && (await this.todos.complete(design.id, design.createdById, this.now()))) {
        await this.projects.recordActivity(project.id, {
          type: 'TODO_COMPLETED',
          actorId: null,
          data: { ...this.line(design), auto: 'DESIGN' },
        });
        changed = true;
      }
    }
    if (await this.settleMaterial(project.id, all)) changed = true;
    const money = all.filter((t) => t.system?.money);
    if (money.length === 0 || !this.production) return changed;
    const state = await this.production.state(project.id);
    if (!state.driven) return changed;
    for (const todo of money) {
      const system = todo.system!;
      const reached = paymentReached(state, system.paymentPercent);
      if (!todo.completedAt && reached && !isLocked(todo)) {
        if (await this.todos.complete(todo.id, todo.createdById, this.now()))
          await this.projects.recordActivity(project.id, {
            type: 'TODO_COMPLETED',
            actorId: null,
            data: { ...this.line(todo), auto: 'PAYMENT' },
            hidden: true,
          });
        changed = true;
      } else if (todo.completedAt && !reached && !system.skippedReason && !system.clearedReason) {
        const reopened = await this.todos.reopen(todo.id);
        if (reopened) {
          await this.projects.recordActivity(project.id, {
            type: 'TODO_REOPENED',
            actorId: null,
            data: { ...this.line(reopened), auto: 'PAYMENT' },
            hidden: true,
          });
          await this.reopened(reopened);
        }
        changed = true;
      }
    }
    return changed;
  }

  /**
   * "Material ready" and the like finish by themselves once the BOQ products are ready, and reopen
   * (only if it was this that finished them) when they no longer are.
   */
  private async settleMaterial(projectId: string, all: Todo[]): Promise<boolean> {
    const auto = all.filter((t) => t.system?.autoFrom === 'BOQ_STOCK');
    if (auto.length === 0 || !this.boqReady) return false;
    const ready = await this.boqReady(projectId);
    if (ready === null) return false;
    let changed = false;
    for (const todo of auto) {
      if (!todo.completedAt && ready && !isLocked(todo) && !todo.system!.skippedReason) {
        if (await this.todos.complete(todo.id, todo.createdById, this.now()))
          await this.projects.recordActivity(projectId, {
            type: 'TODO_COMPLETED',
            actorId: null,
            data: { ...this.line(todo), auto: 'BOQ_STOCK' },
          });
        changed = true;
      } else if (todo.completedAt && !ready && todo.completedById === todo.createdById) {
        const reopened = await this.todos.reopen(todo.id);
        if (reopened) {
          await this.projects.recordActivity(projectId, {
            type: 'TODO_REOPENED',
            actorId: null,
            data: { ...this.line(reopened), auto: 'BOQ_STOCK' },
          });
          await this.reopened(reopened);
        }
        changed = true;
      }
    }
    return changed;
  }

  /**
   * For a project made before the measurement step existed, whose design is not approved yet: adds
   * the step, and makes the design wait for it unless the design is already under way.
   */
  async addMeasurementStep(projectId: string, byId: string): Promise<boolean> {
    const project = await this.projects.basics(projectId);
    if (!project || project.stage === 'CLOSED') return false;
    const all = await this.all(projectId);
    const design = all.find((t) => t.system?.key === DESIGN_KEY);
    if (!design || design.completedAt || all.some((t) => t.system?.measurement)) return false;
    const { items } = await this.master.get(project.projectTypeId ?? undefined);
    const step = items.find((i) => i.measurement);
    if (!step) return false;
    await this.addTo(projectId, byId, true, [step.key]);
    const system = design.system!;
    const started = project.designStage !== 'NOT_STARTED' || hasWork(design);
    await this.todos.update(design.id, {
      system: {
        ...system,
        waitsFor: [...new Set([...system.waitsFor, step.key])],
        ...(started ? {} : { openedAt: null }),
      },
      ...(started ? {} : { assigneeIds: [], dueOn: null }),
    });
    await this.sync(projectId);
    return true;
  }

  /** The sales person changed: an open handover moves to the new one. */
  async reassignHandover(projectId: string, ownerId: string): Promise<void> {
    const todo = (await this.all(projectId)).find((t) => t.system?.key === 'HANDOVER');
    if (!todo || todo.completedAt || isLocked(todo) || todo.assigneeIds.includes(ownerId)) return;
    await this.todos.update(todo.id, { assigneeIds: [ownerId] });
    const project = await this.projects.basics(projectId);
    if (project) await this.alerts.opened(todo, [ownerId], project.name);
  }

  /** Takes over a project that was being run by hand in Production, keeping what is finished. */
  async adopt(projectId: string, byId: string): Promise<void> {
    if (!this.production) return;
    const { items } = await this.production.snapshot(projectId);
    await this.addTo(projectId, byId, true);
    const done = new Map(items.map((i) => [i.key, i]));
    const project = await this.projects.basics(projectId);
    for (const todo of await this.all(projectId)) {
      const system = todo.system;
      if (!system) continue;
      // Production only starts after the design is approved, so it was measured too.
      const was =
        system.key === DESIGN_KEY || system.measurement
          ? { done: true, dueOn: null, files: [] }
          : done.get(system.key);
      if (!was) continue;
      await this.todos.update(todo.id, {
        ...(was.files.length > 0 ? { files: was.files } : {}),
        ...(was.dueOn ? { dueOn: was.dueOn } : {}),
        ...(was.done
          ? {
              system: {
                ...system,
                openedAt: system.openedAt ?? this.now(),
                clearedReason: system.money ? 'Cleared before moving to to-dos' : null,
              },
            }
          : {}),
      });
      if (was.done) await this.todos.complete(todo.id, byId, this.now());
    }
    for (const todo of await this.all(projectId)) await this.announceFiles(todo, byId);
    // Only now: mirroring half-copied to-dos would undo finished stages.
    await this.production.takeOver(projectId);
    if (project) await this.sync(projectId);
  }

  /** Puts an extra requirement's price on the order (null takes it off). */
  async charge(todo: Todo, amount: number | null, byId: string): Promise<boolean> {
    const about = { description: todo.notes, byId };
    return (
      this.production?.setCharge(todo.projectId, todo.id, todo.title, amount, about) ?? false
    );
  }

  /** Tells Docs what a to-do holds now. */
  async announceFiles(todo: Todo, byId: string): Promise<void> {
    if (!this.filesChanged) return;
    const system = todo.system;
    const add = system
      ? (system.keepInDocs ?? true)
      : ((await this.master.get()).otherFilesInDocs ?? true);
    await this.filesChanged({
      projectId: todo.projectId,
      todoId: todo.id,
      title: todo.title,
      tag: system ? 'PRODUCTION' : todo.siteRequirement ? 'EXTRA' : null,
      restricted: system?.money === true,
      add,
      byId,
      files: [
        ...(todo.measurements ?? []).flatMap((m) =>
          m.files.flatMap(({ publicId, fileName, resourceType }) =>
            resourceType === 'video' ? [] : [{ publicId, fileName, resourceType }],
          ),
        ),
        ...todo.files.map(({ publicId, fileName, resourceType }) => ({
          publicId,
          fileName,
          resourceType,
        })),
        ...todo.images.map((image, i) => ({
          publicId: image.publicId,
          fileName: `Photo ${i + 1}.jpg`,
          resourceType: 'image' as const,
        })),
      ],
    });
  }

  private async mirror(projectId: string, all: Todo[]): Promise<void> {
    const locked = all.filter((t) => t.system);
    await this.production?.mirror(
      projectId,
      locked[0]!.createdById,
      locked.map((t) => ({
        key: t.system!.key,
        done: t.completedAt !== null,
        dueOn: t.dueOn,
      })),
    );
  }

  /** The real-world conditions a locked to-do has before it may be ticked. */
  async beforeComplete(actor: ActorRef, todo: Todo): Promise<void> {
    const key = todo.system?.key;
    if (!key) return;
    if (key === DESIGN_KEY) {
      const project = await this.projects.basics(todo.projectId);
      if (project?.designStage === 'APPROVED') return;
      // Ticking it IS the approval: the projects module checks who may approve.
      try {
        await this.projects.approveDesign(actor, todo.projectId);
      } catch (err) {
        if (err instanceof AppError && err.statusCode === 403)
          throw AppError.forbidden(
            'Only the Admin, the Design team lead or a designer on this project can approve the design.',
          );
        throw err;
      }
      return;
    }
    const money = todo.system!.money;
    if ((!money && key !== 'HANDOVER') || !this.production) return;
    let state = await this.production.state(todo.projectId);
    // A design marked "Not needed" before this was understood: open production now.
    if (!state.driven) {
      await this.sync(todo.projectId);
      state = await this.production.state(todo.projectId);
    }
    if (!state.driven) throw AppError.conflict('The design has to be approved first.');
    if (money && !paymentReached(state, todo.system!.paymentPercent))
      throw AppError.conflict(
        'Not enough has been received yet. Record the payment, or use "Clear with amount due".',
      );
    if (key === 'HANDOVER') {
      const open = await this.todos.list({ projectId: todo.projectId, status: 'open' });
      if (state.openRequirements > 0 || open.some((t) => t.siteRequirement))
        throw AppError.conflict('Finish every site requirement before handover.');
      // Close first: if the Final Delivery post is missing, nothing changes.
      await this.projects.close(actor, todo.projectId);
    }
  }

  async open(todo: Todo, project: ProjectBasics, overrideReason?: string): Promise<void> {
    const system = todo.system!;
    // Already handed out while it was waiting: leave the team alone.
    const { assigneeIds, tell, inactiveLead } =
      todo.assigneeIds.length > 0
        ? { assigneeIds: todo.assigneeIds, tell: todo.assigneeIds, inactiveLead: undefined }
        : await this.people(system, project);
    const updated = await this.todos.update(todo.id, {
      system: {
        ...system,
        openedAt: this.now(),
        overrideReason: overrideReason ?? system.overrideReason,
      },
      assigneeIds,
      dueOn:
        todo.dueOn ??
        (system.dueFrom === 'OPEN' && system.dueDays !== null
          ? addDays(this.today(this.now()), system.dueDays)
          : null),
    });
    if (!updated) return;
    // Payment to-dos never reach the project chat (not everyone there may know about money); the
    // line is still kept for the to-do's own history.
    await this.projects.recordActivity(updated.projectId, {
      type: 'TODO_OPENED',
      actorId: null,
      data: this.line(updated),
      ...(system.money ? { hidden: true } : {}),
    });
    // Nobody on it: the Admins have to hand it out, or it sits unnoticed.
    const recipients = updated.assigneeIds.length > 0 ? tell : await this.directory.adminIds();
    await this.alerts.opened(updated, recipients, project.name);
    if (inactiveLead) await this.tellLeadInactive(updated, inactiveLead, project.name);
  }

  private async tellLeadInactive(todo: Todo, lead: string, projectName: string): Promise<void> {
    await this.alerts.leadInactive(todo, await this.directory.adminIds(), lead, projectName);
  }

  /**
   * A finished to-do was reopened: later ones that nobody has touched lock again; the rest stay
   * and are marked "check again".
   */
  async reopened(todo: Todo): Promise<void> {
    if (!todo.system) return;
    for (const later of downstreamOf(todo.system.key, await this.all(todo.projectId))) {
      const system = later.system!;
      if (isLocked(later) || system.overrideReason) continue;
      if (hasWork(later)) {
        await this.todos.update(later.id, { system: { ...system, checkAgain: true } });
      } else {
        await this.todos.update(later.id, {
          system: { ...system, openedAt: null },
          assigneeIds: [],
          ...(system.dueFrom === 'OPEN' ? { dueOn: null } : {}),
        });
      }
    }
  }

  /**
   * People who were waiting for payment clearance and have just joined: one alert each about the
   * open to-dos already assigned to them (their earlier alerts were held back).
   */
  private async welcome(before: ProjectBasics, after: ProjectBasics): Promise<void> {
    const joined = before.pendingMemberIds.filter((id) => after.memberIds.includes(id));
    if (joined.length === 0) return;
    const open = await this.todos.list({ projectId: after.id, status: 'open' });
    for (const userId of joined) {
      const mine = open.filter((t) => t.assigneeIds.includes(userId));
      if (mine.length > 0) await this.alerts.joined(userId, mine, after.name);
    }
  }

  /** What a chat line needs to know about a locked to-do. */
  line(todo: Todo): Record<string, unknown> {
    return {
      todoId: todo.id,
      todoTitle: todo.title,
      team: todo.system?.team,
      highImpact: todo.system?.highImpact ?? false,
    };
  }

  /**
   * Who a locked to-do goes to. A department with nobody on the project gets its head put there.
   * `inactiveLead` names a lead who was given it although their account is off.
   */
  private async people(
    system: SystemTodo,
    project: ProjectBasics,
  ): Promise<{ assigneeIds: string[]; tell: string[]; inactiveLead?: string }> {
    // Handover is the customer's own sales person's, whatever the list says.
    if (system.key === 'HANDOVER') {
      const owner = await this.projects.joinSalesOwner(project.id);
      if (owner) return { assigneeIds: [owner], tell: [owner] };
    }
    if (system.assign === 'NONE') return { assigneeIds: [], tell: [] };
    if (system.assign === 'PERSON') {
      const [person] = await this.directory.find([system.personId!]);
      const ids = person?.active ? [person.id] : [];
      return { assigneeIds: ids, tell: ids };
    }
    // People waiting for payment clearance count: their alerts are held until they join.
    const onProject = (
      await this.directory.find([...project.memberIds, ...project.pendingMemberIds])
    ).filter((u) => u.role === system.team);
    const active = onProject.filter((u) => u.active).map((u) => u.id);
    const lead = onProject.find((u) => project.leadIds.includes(u.id));

    if (system.assign === 'LEAD' && lead) {
      return {
        assigneeIds: [lead.id],
        tell: lead.active ? [lead.id] : [],
        ...(lead.active ? {} : { inactiveLead: lead.name }),
      };
    }
    if (system.assign === 'TEAM' && active.length > 0) {
      const leads = active.filter((id) => project.leadIds.includes(id));
      return { assigneeIds: active, tell: leads.length > 0 ? leads : active };
    }
    const head = (await this.directory.withRole(system.team))
      .filter((u) => u.isLead)
      .sort((a, b) => a.name.localeCompare(b.name))[0];
    if (!head) return { assigneeIds: active, tell: active };
    await this.projects.addToTeam(project.id, head.id, null);
    return { assigneeIds: [head.id], tell: [head.id] };
  }
}
