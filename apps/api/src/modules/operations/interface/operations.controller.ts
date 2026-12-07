import type { Request, RequestHandler } from 'express';
import type { ListOpsQueryDto, OpsItemKey, OpsStageKey } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { ActorRef } from '../domain/ports.js';
import type {
  CompleteStageUseCase,
  GetOperationsUseCase,
  ListOperationsUseCase,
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
} from '../application/usecases/ops.usecases.js';
import type { ProjectValueUseCase } from '../application/usecases/projectValue.usecases.js';

function actorOf(req: Request): ActorRef {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role, isLead: req.user.isLead };
}
const p = (req: Request, name: string): string => String(req.params[name]);
const stage = (req: Request) => p(req, 'stage') as OpsStageKey;

export const makeList = (uc: ListOperationsUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), req.query as unknown as ListOpsQueryDto),
      'OK',
    );
  });

export const makeGet = (uc: GetOperationsUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.execute(actorOf(req), p(req, 'projectId')), 'OK');
  });

export const makeStart = (uc: Pick<StartOperationsUseCase, 'execute'>): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId')),
      'Sent to production.',
      201,
    );
  });

export const makeSetForecast = (uc: SetForecastUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), stage(req), req.body),
      'Forecast saved.',
    );
  });

export const makeSetItem = (uc: SetItemUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(
        actorOf(req),
        p(req, 'projectId'),
        stage(req),
        p(req, 'item') as OpsItemKey,
        req.body,
      ),
      'Saved.',
    );
  });

export const makeComplete = (uc: CompleteStageUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), stage(req), req.body),
      'Stage done.',
    );
  });

export const makeRaise = (uc: RaiseRequirementUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), req.body),
      'Requirement added.',
      201,
    );
  });

export const makeResolve = (uc: ResolveRequirementUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), p(req, 'requirementId'), req.body),
      'Requirement resolved.',
    );
  });

export const makeSignUpload = (uc: SignOpsUploadUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.execute(actorOf(req), p(req, 'projectId')), 'OK');
  });

export const makeRecordPayment = (uc: RecordPaymentUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), req.body),
      'Payment recorded.',
      201,
    );
  });

export const makeRemovePayment = (uc: RemovePaymentUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), p(req, 'paymentId')),
      'Payment removed.',
    );
  });

export const makeSetOrderValue = (uc: SetOrderValueUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), req.body.orderValue),
      'Order value saved.',
    );
  });

export const makeGetValue = (uc: ProjectValueUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.get(actorOf(req), p(req, 'projectId')), 'Project value.');
  });

export const makeAddValue = (uc: ProjectValueUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await uc.add(actorOf(req), p(req, 'projectId'), req.body), 'Value updated.');
  });

const publicIdOf = (req: Request) => String((req.query as { publicId: string }).publicId);

export const makeRemoveItemFile = (uc: RemoveItemFileUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(
        actorOf(req),
        p(req, 'projectId'),
        stage(req),
        p(req, 'item') as OpsItemKey,
        publicIdOf(req),
      ),
      'File removed.',
    );
  });

export const makeRemoveRequirementMedia = (uc: RemoveRequirementMediaUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), p(req, 'requirementId'), publicIdOf(req)),
      'File removed.',
    );
  });
