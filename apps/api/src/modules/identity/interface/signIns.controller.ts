import type { RequestHandler } from 'express';
import type { ListSignInsQueryDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { GetUserAccessUseCase, ListSignInsUseCase } from '../application/usecases/signIns.usecases.js';

export function makeListSignInsController(useCase: ListSignInsUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    const query = req.query as unknown as ListSignInsQueryDto;
    sendSuccess(req, res, await useCase.execute(req.user.role, query), 'OK');
  });
}

export function makeGetUserAccessController(useCase: GetUserAccessUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    if (!req.user) throw AppError.unauthenticated();
    sendSuccess(req, res, await useCase.execute(req.user.role, String(req.params['id'])), 'OK');
  });
}
