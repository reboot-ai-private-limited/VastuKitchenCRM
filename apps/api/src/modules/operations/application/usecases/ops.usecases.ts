import { randomUUID } from 'node:crypto';
import {
  designSettled,
  OPS_ITEM_LABEL,
  OPS_STAGE_LABEL,
  type CompleteStageBodyDto,
  type ListOpsQueryDto,
  type OpsCardDto,
  type OpsItemKey,
  type OpsMediaInputDto,
  type OpsProjectDto,
  type OpsStageKey,
  type RaiseRequirementBodyDto,
  type RecordPaymentBodyDto,
  type ResolveRequirementBodyDto,
  type SetForecastBodyDto,
  type SetItemBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, projectOpsFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { OpsMedia, OpsRecord } from '../../domain/ops.entity.js';
import {
  cannotComplete,
  cannotTick,
  currentStage,
  healthOf,
  newStages,
  stageOf,
  unlock,
} from '../../domain/ops.rules.js';
import { mirrorTodos, snapshotOf, type MirroredTodo } from '../../domain/ops.mirror.js';
import type {
  ActorRef,
  OpsRepositoryPort,
  ProjectBasics,
  ProjectsGatewayPort,
} from '../../domain/ports.js';
import {
  assertCanSee,
  canActOn,
  canRemoveFile,
  canRemoveRequirementMedia,
  canSeeJob,
  canSeePayment,
  canStart,
} from '../services/opsAccess.js';
import type { OpsAlerts } from '../services/opsAlerts.js';
import { visibleCurrent, visibleStages, type OpsViewBuilder } from '../services/opsViews.js';

/** Shared plumbing: load a project's record, check the viewer may see it, save + build the view. */
function withCharges(value: number | null, record: OpsRecord | null): number | null {
  if (value === null) return null;
  return (record?.charges ?? []).reduce((sum, c) => sum + c.amount, value);
}

export class OpsContext {
  constructor(
    readonly ops: OpsRepositoryPort,
    readonly projects: ProjectsGatewayPort,
    readonly views: OpsViewBuilder,
    readonly alerts: OpsAlerts,
    readonly storage: StoragePort,
    readonly now: () => Date = () => new Date(),
    /** The business calendar's today (`YYYY-MM-DD`), for "late". */
    readonly today: () => string = () => new Date().toISOString().slice(0, 10),
  ) {}

  /** Saves the record and keeps the project's status (current step, late or not) in step. */
  async save(record: OpsRecord): Promise<void> {
    await this.ops.save(record);
    await this.syncStep(record);
  }

  async syncStep(record: OpsRecord): Promise<void> {
    const cur = currentStage(record);
    await this.projects.setStep(
      record.projectId,
      cur?.key ?? 'HANDED_OVER',
      cur ? healthOf(cur, this.today()) === 'LATE' : false,
    );
  }

  async load(
    actor: ActorRef,
    projectId: string,
  ): Promise<{ record: OpsRecord; project: ProjectBasics }> {
    const project = await this.projects.basics(projectId);
    const record = project ? await this.ops.findByProject(projectId) : null;
    if (!project || !record) throw AppError.notFound('This project is not in production yet.');
    assertCanSee(actor, record, project);
    return { record, project };
  }

  async loadToAct(actor: ActorRef, projectId: string, key: OpsStageKey) {
    const ctx = await this.load(actor, projectId);
    if (!canActOn(actor, ctx.record, ctx.project, key)) throw AppError.forbidden();
    return ctx;
  }

  view(actor: ActorRef, record: OpsRecord, project: ProjectBasics): Promise<OpsProjectDto> {
    return this.views.project(actor, record, project);
  }

  /** Every uploaded file must sit in this project's ops folder: no borrowing someone else's. */
  media(projectId: string, input: OpsMediaInputDto[], byId: string): OpsMedia[] {
    const folder = projectOpsFolder(this.storage.rootFolder, projectId);
    return input.map((m) => {
      if (!isInFolder(m.publicId, folder)) {
        throw AppError.badRequest('This file was not uploaded to this project.', [
          { path: ['media'], message: 'Upload through this project' },
        ]);
      }
      return {
        kind: m.kind,
        publicId: m.publicId,
        fileName: m.fileName ?? null,
        bytes: m.bytes ?? null,
        durationSec: m.durationSec ?? null,
        resourceType: m.resourceType ?? null,
        format: m.format ?? null,
        byId,
      };
    });
  }
}

function assertNotFromTodos(record: OpsRecord): void {
  if (record.fromTodos) throw AppError.conflict('This project is run from its To-dos tab.');
}

/**
 * Keeps the Production record in step with a project's locked to-dos, so dispatch release, project
 * status and the board keep working from one set of rules. Records started by hand are left alone.
 */
export class MirrorTodosUseCase {
  constructor(private readonly c: OpsContext) {}

  async state(projectId: string) {
    const record = await this.c.ops.findByProject(projectId);
    return {
      inProduction: !!record && !record.fromTodos,
      driven: !!record?.fromTodos,
      paid: record?.payments.reduce((sum, p) => sum + p.amount, 0) ?? 0,
      orderValue: withCharges((await this.c.projects.basics(projectId))?.value ?? null, record),
      openRequirements: record?.requirements.filter((q) => q.status === 'OPEN').length ?? 0,
    };
  }

  /** Sets (or with null, drops) what one extra requirement costs the customer. */
  async setCharge(
    projectId: string,
    todoId: string,
    label: string,
    amount: number | null,
    about: { description?: string | null; byId?: string | null } = {},
  ): Promise<boolean> {
    const record = await this.c.ops.findByProject(projectId);
    if (!record) return false;
    const rest = (record.charges ?? []).filter((c) => c.todoId !== todoId);
    const old = (record.charges ?? []).find((c) => c.todoId === todoId);
    if (amount === null && !old) return true;
    const on = this.c.today();
    if (amount === null && old)
      record.removedCharges = [
        ...(record.removedCharges ?? []),
        // Field by field: the stored entry may be a database sub-document.
        {
          todoId: old.todoId,
          label: old.label,
          amount: old.amount,
          description: old.description ?? null,
          ...(old.on ? { on: old.on } : {}),
          byId: old.byId ?? null,
          removedOn: on,
          removedById: about.byId ?? null,
        },
      ];
    record.charges =
      amount === null
        ? rest
        : [
            ...rest,
            {
              todoId,
              label,
              amount,
              description: about.description ?? null,
              on,
              byId: about.byId ?? null,
            },
          ];
    await this.c.ops.save(record);
    return true;
  }

  async snapshot(projectId: string) {
    const record = await this.c.ops.findByProject(projectId);
    return { items: record ? snapshotOf(record) : [] };
  }

  async takeOver(projectId: string): Promise<void> {
    const record = await this.c.ops.findByProject(projectId);
    if (!record || record.fromTodos) return;
    record.fromTodos = true;
    await this.c.ops.save(record);
  }

  async execute(projectId: string, byId: string, todos: MirroredTodo[]): Promise<void> {
    const project = await this.c.projects.basics(projectId);
    if (!project) return;
    let record = await this.c.ops.findByProject(projectId);
    const now = this.c.now();
    if (!record) {
      if (project.stage === 'CLOSED' || !designSettled(project.designStage)) return;
      record = await this.c.ops.create({
        projectId,
        stages: newStages(now),
        requirements: [],
        payments: [],
        startedAt: now,
        startedById: byId,
        fromTodos: true,
      });
      await this.c.projects.setStage(projectId, 'PRODUCTION');
    }
    if (!record.fromTodos) return;

    const before = JSON.stringify(record.stages);
    mirrorTodos(record, todos, now);
    if (JSON.stringify(record.stages) === before) return;
    await this.c.save(record);
    if (stageOf(record, 'PAYMENT').status === 'DONE')
      await this.c.projects.markPaymentCleared(projectId);
    if (stageOf(record, 'DISPATCH').status === 'DONE')
      await this.c.projects.setStage(projectId, 'SITE');
  }
}

/** "Send to production": opens the operations record once design is approved. */
export const HAND_START_RETIRED =
  'Production now runs from the project’s To-dos. An Admin can add the production to-dos there.';

/**
 * What "Start production" answers now, for the phone app and the assistant. Starting by hand would
 * make a record that no screen can run.
 */
export class RetiredStartUseCase {
  async execute(_actor: ActorRef, _projectId: string): Promise<OpsProjectDto> {
    throw AppError.conflict(HAND_START_RETIRED);
  }
}

export class StartOperationsUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string): Promise<OpsProjectDto> {
    const project = await this.c.projects.basics(projectId);
    if (!project) throw AppError.notFound('Project not found.');
    if (!canStart(actor, project)) throw AppError.forbidden();
    if (project.stage === 'CLOSED') throw AppError.conflict('This project is closed.');
    if (!designSettled(project.designStage))
      throw AppError.conflict('The design must be approved before production starts.');
    if (await this.c.ops.findByProject(projectId))
      throw AppError.conflict('This project is already in production.');

    const now = this.c.now();
    const record = await this.c.ops.create({
      projectId,
      stages: newStages(now),
      requirements: [],
      payments: [],
      startedAt: now,
      startedById: actor.id,
    });
    await this.c.projects.setStage(projectId, 'PRODUCTION');
    await this.c.syncStep(record);
    await this.c.projects.recordActivity(projectId, {
      type: 'OPS_STARTED',
      actorId: actor.id,
      data: {},
    });
    await this.c.alerts.started(project, record, actor.id);
    return this.c.view(actor, record, project);
  }
}

export class GetOperationsUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string): Promise<OpsProjectDto> {
    const { record, project } = await this.c.load(actor, projectId);
    return this.c.view(actor, record, project);
  }
}

/** The board (every job) or "my queue" (jobs whose current stage I work). Late first, then by date. */
export class ListOperationsUseCase {
  constructor(
    private readonly c: OpsContext,
    private readonly today: () => string,
  ) {}

  async execute(actor: ActorRef, query: ListOpsQueryDto): Promise<OpsCardDto[]> {
    const records = await this.c.ops.listAll();
    const basics = await this.c.projects.manyBasics(records.map((r) => r.projectId));
    const byId = new Map(basics.map((p) => [p.id, p]));
    const today = this.today();

    const rows: Array<{ record: OpsRecord; project: ProjectBasics }> = [];
    const money = canSeePayment(actor);
    for (const record of records) {
      const project = byId.get(record.projectId);
      if (!project || !canSeeJob(actor, record, project)) continue;
      const cur = visibleCurrent(record, money);
      const visible = visibleStages(record, money);
      if (query.stage && cur?.key !== query.stage) continue;
      if (query.lateOnly && !visible.some((s) => healthOf(s, today) === 'LATE')) continue;
      rows.push({ record, project });
    }

    const cards = await this.c.views.cards(actor, rows);
    const mine = query.view === 'mine' ? cards.filter((x) => x.mine) : cards;
    const RANK = { LATE: 0, AT_RISK: 1, ON_TRACK: 2, NONE: 3, DONE: 4 } as const;
    return mine.sort(
      (a, b) =>
        RANK[a.health] - RANK[b.health] ||
        (a.forecastOn ?? '9999').localeCompare(b.forecastOn ?? '9999') ||
        a.projectName.localeCompare(b.projectName),
    );
  }
}

/**
 * Sets or moves a stage's forecast. The first date is free; every MOVE needs a reason, is kept in
 * the history and alerts the Admins and the people on this stage and the next.
 */
export class SetForecastUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    key: OpsStageKey,
    input: SetForecastBodyDto,
  ): Promise<OpsProjectDto> {
    const { record, project } = await this.c.loadToAct(actor, projectId, key);
    assertNotFromTodos(record);
    const stage = stageOf(record, key);
    if (stage.status === 'DONE') throw AppError.conflict('This stage is already done.');
    const from = stage.forecastOn;
    if (from === input.forecastOn) return this.c.view(actor, record, project);
    if (from !== null && !input.reason) {
      throw AppError.badRequest('Say why the date is moving.', [
        { path: ['reason'], message: 'A reason is needed to move a forecast' },
      ]);
    }

    stage.forecastOn = input.forecastOn;
    stage.forecastChanges.push({
      from,
      to: input.forecastOn,
      reason: from === null ? null : (input.reason ?? null),
      byId: actor.id,
      at: this.c.now(),
    });
    await this.c.save(record);

    if (from !== null) {
      await this.c.projects.recordActivity(projectId, {
        type: 'OPS_FORECAST_CHANGED',
        actorId: actor.id,
        data: { label: OPS_STAGE_LABEL[key], stage: key, from, to: input.forecastOn },
      });
      await this.c.alerts.forecastChanged(
        project,
        record,
        stage,
        from,
        input.reason ?? '',
        actor.id,
      );
    }
    return this.c.view(actor, record, project);
  }
}

/** Ticks (or unticks) a production list or a factory step, optionally attaching the list's file. */
export class SetItemUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    key: OpsStageKey,
    itemKey: OpsItemKey,
    input: SetItemBodyDto,
  ): Promise<OpsProjectDto> {
    const { record, project } = await this.c.loadToAct(actor, projectId, key);
    assertNotFromTodos(record);
    const why = cannotTick(record, key, itemKey, input.done);
    if (why) throw AppError.conflict(why);

    const item = stageOf(record, key).items.find((i) => i.key === itemKey)!;
    const files = this.c.media(projectId, input.files ?? [], actor.id);
    const wasDone = item.done;
    const now = this.c.now();
    const existingIds = new Set(item.files.map((f) => f.publicId));
    item.files.push(...files.filter((f) => !existingIds.has(f.publicId)));
    item.done = input.done;
    item.doneAt = input.done ? (item.doneAt ?? now) : null;
    item.doneById = input.done ? (item.doneById ?? actor.id) : null;

    // Material can open as soon as the cut list and hardware BOQ are in.
    const opened = unlock(record, now);
    await this.c.save(record);

    if (input.done && !wasDone) {
      await this.c.projects.recordActivity(projectId, {
        type: 'OPS_ITEM_DONE',
        actorId: actor.id,
        data: { label: OPS_ITEM_LABEL[itemKey], item: itemKey },
      });
    }
    if (opened.length > 0) await this.c.alerts.stagesOpened(project, record, opened, actor.id);
    return this.c.view(actor, record, project);
  }
}

/**
 * Marks a stage done. PAYMENT records the amount and mode; HANDOVER closes the project (which needs
 * the Final Delivery post, exactly like the Close button). Unlocks and announces what comes next.
 */
export class CompleteStageUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    key: OpsStageKey,
    input: CompleteStageBodyDto,
  ): Promise<OpsProjectDto> {
    const { record, project } = await this.c.loadToAct(actor, projectId, key);
    assertNotFromTodos(record);
    const why = cannotComplete(record, key);
    if (why) throw AppError.conflict(why);
    const stage = stageOf(record, key);
    const now = this.c.now();

    // "Clear for dispatch": on the strength of the payments recorded, or a note saying why not.
    if (key === 'PAYMENT' && record.payments.length === 0 && !input.note) {
      throw AppError.badRequest(
        'Record the payment received, or add a note saying why it can go.',
        [{ path: ['note'], message: 'No payment recorded yet' }],
      );
    }
    // Close first: if the Final Delivery post is missing, nothing here changes.
    if (key === 'HANDOVER') await this.c.projects.close(actor, projectId);

    stage.status = 'DONE';
    stage.doneAt = now;
    stage.doneById = actor.id;
    stage.note = input.note ?? null;
    const opened = unlock(record, now);
    await this.c.save(record);

    if (key === 'DISPATCH') await this.c.projects.setStage(projectId, 'SITE');
    // Payment cleared: Dispatch / Installation people waiting on it join the project now, so the
    // "ready to dispatch" alert below reaches them.
    let team = project;
    if (key === 'PAYMENT') await this.c.projects.markPaymentCleared(projectId);
    // The sales person joins at handover: re-read so the alert reaches them.
    if (key === 'PAYMENT' || opened.includes('HANDOVER'))
      team = (await this.c.projects.basics(projectId)) ?? project;
    await this.c.projects.recordActivity(projectId, {
      type: 'OPS_STAGE_DONE',
      actorId: actor.id,
      // The team timeline is visible to every member, so it never carries money.
      data: { label: OPS_STAGE_LABEL[key], stage: key },
    });
    if (key === 'PAYMENT') await this.c.alerts.paymentCleared(team, actor.id);
    if (opened.length > 0) await this.c.alerts.stagesOpened(team, record, opened, actor.id);
    return this.c.view(actor, record, team);
  }
}

/** Something more the site needs (text, photos, video, a voice note), once the job left the factory. */
export class RaiseRequirementUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    input: RaiseRequirementBodyDto,
  ): Promise<OpsProjectDto> {
    const { record, project } = await this.c.load(actor, projectId);
    if (stageOf(record, 'HANDOVER').status === 'DONE')
      throw AppError.conflict('This project has been handed over.');
    const media = this.c.media(projectId, input.media, actor.id);
    record.requirements.push({
      id: randomUUID(),
      text: input.text,
      media,
      status: 'OPEN',
      raisedById: actor.id,
      raisedAt: this.c.now(),
      resolvedById: null,
      resolvedAt: null,
      resolution: null,
    });
    await this.c.save(record);
    await this.c.projects.recordActivity(projectId, {
      type: 'OPS_REQUIREMENT_RAISED',
      actorId: actor.id,
      data: { title: input.text.slice(0, 80) },
    });
    await this.c.alerts.requirementRaised(project, record, input.text, actor.id);
    return this.c.view(actor, record, project);
  }
}

export class ResolveRequirementUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    requirementId: string,
    input: ResolveRequirementBodyDto,
  ): Promise<OpsProjectDto> {
    const { record, project } = await this.c.load(actor, projectId);
    const canResolve =
      canActOn(actor, record, project, 'INSTALLATION') ||
      canActOn(actor, record, project, 'HANDOVER');
    if (!canResolve) throw AppError.forbidden();
    const q = record.requirements.find((x) => x.id === requirementId);
    if (!q) throw AppError.notFound('Requirement not found.');
    if (q.status === 'RESOLVED') return this.c.view(actor, record, project);
    q.status = 'RESOLVED';
    q.resolvedById = actor.id;
    q.resolvedAt = this.c.now();
    q.resolution = input.resolution ?? null;
    await this.c.save(record);
    await this.c.projects.recordActivity(projectId, {
      type: 'OPS_REQUIREMENT_RESOLVED',
      actorId: actor.id,
      data: { title: q.text.slice(0, 80) },
    });
    return this.c.view(actor, record, project);
  }
}

/** A ticket to upload a list, photo, video or voice note into this project's ops folder. */
export class SignOpsUploadUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string): Promise<UploadTicketDto> {
    await this.c.load(actor, projectId);
    return this.c.storage.signFileUpload(projectOpsFolder(this.c.storage.rootFolder, projectId));
  }
}

/** For the reminders run: alert every stage past its forecast and not done (once per stage per day). */
export class AlertOverdueUseCase {
  constructor(
    private readonly c: OpsContext,
    private readonly today: () => string,
  ) {}

  async execute(): Promise<number> {
    const today = this.today();
    // Every job's "late" flag can flip with the date alone: refresh them all.
    for (const r of await this.c.ops.listAll()) await this.c.syncStep(r);
    const records = await this.c.ops.findWithLateStages(today, 200);
    let sent = 0;
    for (const record of records) {
      const project = await this.c.projects.basics(record.projectId);
      // A to-do project's late work is already reminded to-do by to-do.
      if (!project || project.stage === 'CLOSED' || record.fromTodos) continue;
      for (const stage of record.stages) {
        if (stage.status === 'DONE' || healthOf(stage, today) !== 'LATE') continue;
        sent += await this.c.alerts.overdue(project, record, stage, today);
      }
    }
    return sent;
  }
}

/**
 * Jobs paid before projects recorded the clearance (or whose clearance write failed): mark them
 * cleared, so their Dispatch / Installation people get in. Safe to run on every start: a project
 * already cleared is left as it is.
 */
export class RepairClearancesUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(): Promise<number> {
    let n = 0;
    for (const record of await this.c.ops.listAll()) {
      await this.c.syncStep(record);
      if (stageOf(record, 'PAYMENT').status !== 'DONE') continue;
      await this.c.projects.markPaymentCleared(record.projectId);
      n++;
    }
    return n;
  }
}

/* ── payments ─────────────────────────────────────────────────────────────── */

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * Records a receipt (part or all of what is owed, any mode). Accounts and Admin, any time after
 * "Send to production" (advances included). The team timeline says a payment was recorded but
 * never the amount; the Admins and the salesperson are told the amount and the balance.
 */
export class RecordPaymentUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string, input: RecordPaymentBodyDto) {
    const { record, project } = await this.c.loadToAct(actor, projectId, 'PAYMENT');
    const now = this.c.now();
    record.payments.push({
      id: randomUUID(),
      amount: input.amount,
      mode: input.mode,
      paidOn: input.paidOn ?? this.c.today(),
      reference: input.reference ?? null,
      note: input.note ?? null,
      byId: actor.id,
      at: now,
    });
    await this.c.save(record);
    const paid = record.payments.reduce((sum, p) => sum + p.amount, 0);
    const balance = project.value === null ? null : withCharges(project.value, record)! - paid;
    await this.c.alerts.paymentReceived(
      project,
      `${rupees(input.amount)} received${balance === null ? '' : ` · due ${rupees(balance)}`}`,
      actor.id,
    );
    return this.c.view(actor, record, project);
  }
}

/** Removes a receipt entered by mistake (Accounts, Admin). */
export class RemovePaymentUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string, paymentId: string) {
    const { record, project } = await this.c.loadToAct(actor, projectId, 'PAYMENT');
    const before = record.payments.length;
    record.payments = record.payments.filter((p) => p.id !== paymentId);
    if (record.payments.length === before) throw AppError.notFound('Payment not found.');
    await this.c.save(record);
    return this.c.view(actor, record, project);
  }
}

/** Corrects the order value (what the customer owes in total). Accounts, Admin. */
export class SetOrderValueUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string, orderValue: number) {
    const { record, project } = await this.c.loadToAct(actor, projectId, 'PAYMENT');
    await this.c.projects.setValue(projectId, orderValue);
    return this.c.view(actor, record, { ...project, value: orderValue });
  }
}

/* ── removing files ──────────────────────────────────────────────────────── */

/**
 * Removes a file from a stage's list (the uploader, that stage's team, or the Admin). Removing the
 * last file of a list unticks it: the list is no longer there.
 */
export class RemoveItemFileUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(
    actor: ActorRef,
    projectId: string,
    key: OpsStageKey,
    itemKey: OpsItemKey,
    publicId: string,
  ) {
    const { record, project } = await this.c.load(actor, projectId);
    const stage = stageOf(record, key);
    const item = stage.items.find((i) => i.key === itemKey);
    const file = item?.files.find((f) => f.publicId === publicId);
    if (!item || !file) throw AppError.notFound('File not found.');
    if (!canRemoveFile(actor, record, project, key, file.byId)) throw AppError.forbidden();
    const remaining = item.files.filter((f) => f.publicId !== publicId);
    const willUntick = remaining.length === 0 && item.done && stage.status !== 'DONE';
    if (willUntick) {
      const why = cannotTick(record, key, itemKey, false);
      if (why) throw AppError.conflict(why);
    }
    item.files = remaining;
    if (willUntick) {
      item.done = false;
      item.doneAt = null;
      item.doneById = null;
    }
    await this.c.save(record);
    await this.c.storage.deleteAsset(publicId).catch(() => undefined);
    return this.c.view(actor, record, project);
  }
}

/** Removes a photo / video / voice note from an additional requirement. */
export class RemoveRequirementMediaUseCase {
  constructor(private readonly c: OpsContext) {}

  async execute(actor: ActorRef, projectId: string, requirementId: string, publicId: string) {
    const { record, project } = await this.c.load(actor, projectId);
    const q = record.requirements.find((r) => r.id === requirementId);
    const m = q?.media.find((x) => x.publicId === publicId);
    if (!q || !m) throw AppError.notFound('File not found.');
    if (!canRemoveRequirementMedia(actor, record, project, q.raisedById, m.byId))
      throw AppError.forbidden();
    q.media = q.media.filter((x) => x.publicId !== publicId);
    await this.c.save(record);
    await this.c.storage.deleteAsset(publicId).catch(() => undefined);
    return this.c.view(actor, record, project);
  }
}
