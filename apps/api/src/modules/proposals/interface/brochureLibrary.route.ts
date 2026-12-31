import { Router } from 'express';
import { brochureLibrarySchema } from '@vastu/contracts';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { brochureLibrary } from '../infrastructure/brochureLibrary.js';

export function brochureLibraryRouter(library: ReturnType<typeof brochureLibrary>) {
  const router = Router();
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await library.list(req.user?.role === 'ADMIN'), 'Brochures loaded.');
    }),
  );
  router.use((req, _res, next) =>
    req.user?.role === 'ADMIN' ? next() : next(AppError.forbidden()),
  );
  router.post(
    '/upload/sign',
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, library.sign(), 'Upload ready.');
    }),
  );
  router.put(
    '/',
    validate({ body: brochureLibrarySchema }),
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await library.save(req.body), 'Brochures saved.');
    }),
  );
  return router;
}
