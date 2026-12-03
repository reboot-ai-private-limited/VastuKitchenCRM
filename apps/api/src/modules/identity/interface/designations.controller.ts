import type { RequestHandler } from 'express';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { AppError } from '@/shared/errors/AppError.js';
import type {
  ApplyDesignationRoleUseCase,
  CreateDesignationUseCase,
  ListDesignationsUseCase,
  UpdateDesignationUseCase,
} from '../application/usecases/designations.usecase.js';

function actorOf(req: Parameters<RequestHandler>[0]) {
  if (!req.user) throw AppError.unauthenticated();
  return { role: req.user.role, isLead: req.user.isLead };
}

export function makeApplyDesignationRoleController(useCase: ApplyDesignationRoleUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(actorOf(req), String(req.params['id'])), 'Access applied.');
  });
}

export function makeListDesignationsController(useCase: ListDesignationsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const includeInactive = (req.query as { includeInactive?: boolean }).includeInactive ?? false;
    sendSuccess(req, res, await useCase.execute(includeInactive), 'OK');
  });
}

export function makeCreateDesignationController(useCase: CreateDesignationUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(req.body.name, req.body.role ?? null, actorOf(req)), 'Designation created.', 201);
  });
}

export function makeUpdateDesignationController(useCase: UpdateDesignationUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await useCase.execute(String(req.params['id']), req.body, actorOf(req)),
      'Designation updated.',
    );
  });
}
