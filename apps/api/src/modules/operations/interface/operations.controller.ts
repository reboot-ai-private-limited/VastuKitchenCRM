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
  SetOwnerUseCase,
  SignOpsUploadUseCase,
  StartOperationsUseCase,
} from '../application/usecases/ops.usecases.js';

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

export const makeStart = (uc: StartOperationsUseCase): RequestHandler =>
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

export const makeSetOwner = (uc: SetOwnerUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await uc.execute(actorOf(req), p(req, 'projectId'), stage(req), req.body.ownerId),
      'Owner saved.',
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
