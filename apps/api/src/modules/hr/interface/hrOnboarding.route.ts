import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import { changeDraftPhoneBodySchema, onboardingDraftSchema, onboardingParamsSchema } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { OnboardingUseCases } from '../application/usecases/onboarding.usecases.js';

const security = [{ bearerAuth: [] }];
const doc = (method: 'get' | 'post' | 'delete', path: string, summary: string, request: Record<string, unknown> | undefined, responses: Record<string | number, unknown>, description?: string) =>
  openApiRegistry.registerPath({ method, path, tags: ['HR / Onboarding'], security, summary, ...(description ? { description } : {}), ...(request ? { request } : {}), responses } as never);

doc('get', '/api/hr/onboarding/drafts', 'People still being onboarded, and what each still needs (Employees: view)', undefined, { 200: okResponse('Newest first', z.array(onboardingDraftSchema)) });
doc('get', '/api/hr/onboarding/{userId}', 'One draft and what it still needs (Employees: view)', { params: onboardingParamsSchema }, { 200: okResponse('The draft', onboardingDraftSchema), 404: errorResponse('Not a draft') });
doc('post', '/api/hr/onboarding/{userId}/complete', 'Finish onboarding: they go live (Employees: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Onboarded', onboardingDraftSchema), 400: errorResponse('Something is still missing') },
  'Needs a role, a joining date, and the salary (or daily rate). From now on they are in attendance and payroll.');
doc('post', '/api/hr/onboarding/{userId}/phone', "Correct a draft's mobile number (Employees: edit)", { params: onboardingParamsSchema, body: { content: { 'application/json': { schema: changeDraftPhoneBodySchema } } } }, { 200: okResponse('Changed', onboardingDraftSchema), 404: errorResponse('Not a draft'), 409: errorResponse('Number already used') },
  'Only while they are a draft. The number is their login, so they are signed out.');
doc('delete', '/api/hr/onboarding/{userId}', 'Throw a draft away with everything saved for it (Employees: edit)', { params: onboardingParamsSchema }, { 200: okResponse('Removed', z.object({})), 404: errorResponse('Not a draft') },
  'Only drafts: a person who is already onboarded is never removed this way.');

export function addHrOnboardingRoutes(router: Router, uc: OnboardingUseCases): void {
  const actorId = (req: Request) => {
    if (!req.user) throw AppError.unauthenticated();
    return req.user.sub;
  };
  const h = (fn: (req: Request) => Promise<unknown>, message = 'OK'): RequestHandler => asyncHandler(async (req, res) => sendSuccess(req, res, await fn(req), message));
  const view = requireSection('employees');
  const edit = requireSection('employees', 'EDIT');
  const id = (req: Request) => String(req.params['userId']);

  router.get('/onboarding/drafts', view, h(() => uc.list()));
  router.get('/onboarding/:userId', view, validate({ params: onboardingParamsSchema }), h((req) => uc.get(id(req))));
  router.post('/onboarding/:userId/complete', edit, validate({ params: onboardingParamsSchema }), h((req) => uc.complete(actorId(req), id(req)), 'They are now live.'));
  router.post('/onboarding/:userId/phone', edit, validate({ params: onboardingParamsSchema, body: changeDraftPhoneBodySchema }), h((req) => uc.changePhone(actorId(req), id(req), String(req.body.phone)), 'Number changed.'));
  router.delete(
    '/onboarding/:userId',
    edit,
    validate({ params: onboardingParamsSchema }),
    h(async (req) => {
      await uc.discard(actorId(req), id(req));
      return {};
    }, 'Draft removed.'),
  );
}
