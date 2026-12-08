import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { todayIn } from '@/shared/time/businessDate.js';
import { OpsAlerts } from './application/services/opsAlerts.js';
import { OpsViewBuilder } from './application/services/opsViews.js';
import {
  AlertOverdueUseCase,
  CompleteStageUseCase,
  GetOperationsUseCase,
  ListOperationsUseCase,
  MirrorTodosUseCase,
  OpsContext,
  RepairClearancesUseCase,
  RaiseRequirementUseCase,
  ResolveRequirementUseCase,
  SetForecastUseCase,
  SetItemUseCase,
  RecordPaymentUseCase,
  RemoveItemFileUseCase,
  RemovePaymentUseCase,
  RemoveRequirementMediaUseCase,
  SetOrderValueUseCase,
  SignOpsUploadUseCase,
  RetiredStartUseCase,
} from './application/usecases/ops.usecases.js';
import { ProjectValueUseCase } from './application/usecases/projectValue.usecases.js';
import { MongoValueEntryRepository } from './infrastructure/valueEntry.adapter.js';
import {
  IdentityUserDirectory,
  NotificationsAlertSender,
  ProjectsGateway,
} from './infrastructure/gateways.adapter.js';
import { MongoOpsRepository } from './infrastructure/mongoOps.adapter.js';
import * as c from './interface/operations.controller.js';
import { buildOperationsRouter } from './interface/operations.route.js';
import type { ActorRef } from './domain/ports.js';
import type { OperationsPublicContract } from './operations.public.js';

export interface OperationsContainer {
  contract: OperationsPublicContract;
  buildRouter: () => Router;
}

export interface OperationsDeps {
  projects: ProjectsPublicContract;
  identity: IdentityPublicContract;
  notifications: NotificationsPublicContract;
  storage: StoragePort;
  events?: EventBus;
}

export function buildOperationsContainer(deps: OperationsDeps): OperationsContainer {
  const ops = new MongoOpsRepository();
  const projects = new ProjectsGateway(deps.projects);
  const directory = new IdentityUserDirectory(deps.identity);
  const sender = new NotificationsAlertSender(deps.notifications);

  const today = () => todayIn(env.BUSINESS_TIMEZONE, new Date());
  const views = new OpsViewBuilder(directory, deps.storage, today);
  const alerts = new OpsAlerts(sender, directory);
  const ctx = new OpsContext(ops, projects, views, alerts, deps.storage, undefined, today);
  const overdue = new AlertOverdueUseCase(ctx, today);
  const listBoard = new ListOperationsUseCase(ctx, today);
  const getProjectOps = new GetOperationsUseCase(ctx);
  const startOps = new RetiredStartUseCase();
  const setForecast = new SetForecastUseCase(ctx);
  const setItem = new SetItemUseCase(ctx);
  const completeStage = new CompleteStageUseCase(ctx);
  const recordPayment = new RecordPaymentUseCase(ctx);
  const mirror = new MirrorTodosUseCase(ctx);
  const removePayment = new RemovePaymentUseCase(ctx);
  const setOrderValue = new SetOrderValueUseCase(ctx);
  // Money moved: payment to-dos finish (or reopen) by themselves.
  const announce = <A extends unknown[], R>(useCase: {
    execute: (actor: ActorRef, projectId: string, ...rest: A) => Promise<R>;
  }) => {
    const run = useCase.execute.bind(useCase);
    useCase.execute = async (actor, projectId, ...rest) => {
      const result = await run(actor, projectId, ...rest);
      deps.events?.emit('project.paymentsChanged', { projectId });
      return result;
    };
  };
  announce(recordPayment);
  announce(removePayment);
  announce(setOrderValue);
  const projectValue = new ProjectValueUseCase(ctx, new MongoValueEntryRepository(), directory);
  const addValue = projectValue.add.bind(projectValue);
  projectValue.add = async (actor, projectId, input) => {
    const result = await addValue(actor, projectId, input);
    deps.events?.emit('project.paymentsChanged', { projectId });
    return result;
  };

  return {
    contract: {
      todoState: (projectId) => mirror.state(projectId),
      setCharge: async (projectId, todoId, label, amount, about) => {
        const saved = await mirror.setCharge(projectId, todoId, label, amount, about);
        deps.events?.emit('project.paymentsChanged', { projectId });
        return saved;
      },
      todoSnapshot: (projectId) => mirror.snapshot(projectId),
      takeOverByTodos: (projectId) => mirror.takeOver(projectId),
      mirrorTodos: (projectId, byId, todos) => mirror.execute(projectId, byId, todos),
      alertOverdue: () => overdue.execute(),
      repairClearances: () => new RepairClearancesUseCase(ctx).execute(),
      listBoard: (actor, query) => listBoard.execute(actor, query),
      getProjectOps: (actor, projectId) => getProjectOps.execute(actor, projectId),
      startOps: (actor, projectId) => startOps.execute(actor, projectId),
      setForecast: (actor, projectId, stage, body) =>
        setForecast.execute(actor, projectId, stage, body),
      setItem: (actor, projectId, stage, item, body) =>
        setItem.execute(actor, projectId, stage, item, body),
      completeStage: (actor, projectId, stage, body) =>
        completeStage.execute(actor, projectId, stage, body),
      recordPayment: (actor, projectId, body) => recordPayment.execute(actor, projectId, body),
    },
    buildRouter: () =>
      buildOperationsRouter({
        list: c.makeList(listBoard),
        get: c.makeGet(getProjectOps),
        start: c.makeStart(startOps),
        setForecast: c.makeSetForecast(setForecast),
        setItem: c.makeSetItem(setItem),
        complete: c.makeComplete(completeStage),
        raise: c.makeRaise(new RaiseRequirementUseCase(ctx)),
        resolve: c.makeResolve(new ResolveRequirementUseCase(ctx)),
        signUpload: c.makeSignUpload(new SignOpsUploadUseCase(ctx)),
        recordPayment: c.makeRecordPayment(recordPayment),
        removePayment: c.makeRemovePayment(removePayment),
        setOrderValue: c.makeSetOrderValue(setOrderValue),
        getValue: c.makeGetValue(projectValue),
        addValue: c.makeAddValue(projectValue),
        removeItemFile: c.makeRemoveItemFile(new RemoveItemFileUseCase(ctx)),
        removeRequirementMedia: c.makeRemoveRequirementMedia(
          new RemoveRequirementMediaUseCase(ctx),
        ),
      }),
  };
}
