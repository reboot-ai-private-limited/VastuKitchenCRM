import type { Router } from 'express';
import { env } from '@/config/env.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { todayIn } from '@/shared/time/businessDate.js';
import { OpsAlerts } from './application/services/opsAlerts.js';
import { OpsViewBuilder } from './application/services/opsViews.js';
import {
  AlertOverdueUseCase,
  CompleteStageUseCase,
  GetOperationsUseCase,
  ListOperationsUseCase,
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
  StartOperationsUseCase,
} from './application/usecases/ops.usecases.js';
import {
  IdentityUserDirectory,
  NotificationsAlertSender,
  ProjectsGateway,
} from './infrastructure/gateways.adapter.js';
import { MongoOpsRepository } from './infrastructure/mongoOps.adapter.js';
import * as c from './interface/operations.controller.js';
import { buildOperationsRouter } from './interface/operations.route.js';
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

  return {
    contract: {
      alertOverdue: () => overdue.execute(),
      repairClearances: () => new RepairClearancesUseCase(ctx).execute(),
    },
    buildRouter: () =>
      buildOperationsRouter({
        list: c.makeList(new ListOperationsUseCase(ctx, today)),
        get: c.makeGet(new GetOperationsUseCase(ctx)),
        start: c.makeStart(new StartOperationsUseCase(ctx)),
        setForecast: c.makeSetForecast(new SetForecastUseCase(ctx)),
        setItem: c.makeSetItem(new SetItemUseCase(ctx)),
        complete: c.makeComplete(new CompleteStageUseCase(ctx)),
        raise: c.makeRaise(new RaiseRequirementUseCase(ctx)),
        resolve: c.makeResolve(new ResolveRequirementUseCase(ctx)),
        signUpload: c.makeSignUpload(new SignOpsUploadUseCase(ctx)),
        recordPayment: c.makeRecordPayment(new RecordPaymentUseCase(ctx)),
        removePayment: c.makeRemovePayment(new RemovePaymentUseCase(ctx)),
        setOrderValue: c.makeSetOrderValue(new SetOrderValueUseCase(ctx)),
        removeItemFile: c.makeRemoveItemFile(new RemoveItemFileUseCase(ctx)),
        removeRequirementMedia: c.makeRemoveRequirementMedia(
          new RemoveRequirementMediaUseCase(ctx),
        ),
      }),
  };
}
