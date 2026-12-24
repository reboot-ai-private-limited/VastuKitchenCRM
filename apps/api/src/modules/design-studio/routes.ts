import { Router, type Request } from 'express';
import {
  aiDesignLeadParamsSchema,
  aiDesignParamsSchema,
  generateAiDesignBodySchema,
  saveAiDesignBodySchema,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { DesignStudioService } from './service.js';

const MAKERS = ['ADMIN', 'SALES', 'DESIGNER'];

function actorOf(req: Request) {
  if (!req.user) throw AppError.unauthenticated();
  if (!MAKERS.includes(req.user.role)) throw AppError.forbidden();
  return { id: req.user.sub, role: req.user.role, isLead: req.user.isLead };
}

/** Mounted at the root of /api: the paths are under a lead. */
export function buildDesignStudioRouter(service: DesignStudioService): Router {
  const router = Router();
  const base = '/leads/:leadId/ai-designs';
  const gate = [authenticate, requireSection('leads')];
  const lead = validate({ params: aiDesignLeadParamsSchema });
  const leadId = (req: Request) => String(req.params['leadId']);

  router.get(
    base,
    gate,
    lead,
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await service.list(actorOf(req), leadId(req)));
    }),
  );
  router.post(
    `${base}/generate`,
    gate,
    validate({ params: aiDesignLeadParamsSchema, body: generateAiDesignBodySchema }),
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await service.generate(actorOf(req), leadId(req), req.body));
    }),
  );
  router.post(
    `${base}/upload/sign`,
    gate,
    lead,
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await service.signUpload(actorOf(req), leadId(req)));
    }),
  );
  router.post(
    base,
    gate,
    validate({ params: aiDesignLeadParamsSchema, body: saveAiDesignBodySchema }),
    asyncHandler(async (req, res) => {
      sendSuccess(req, res, await service.save(actorOf(req), leadId(req), req.body), 'Saved.', 201);
    }),
  );
  router.delete(
    `${base}/:id`,
    gate,
    validate({ params: aiDesignParamsSchema }),
    asyncHandler(async (req, res) => {
      await service.remove(actorOf(req), leadId(req), String(req.params['id']));
      sendSuccess(req, res, {}, 'Deleted.');
    }),
  );
  return router;
}
