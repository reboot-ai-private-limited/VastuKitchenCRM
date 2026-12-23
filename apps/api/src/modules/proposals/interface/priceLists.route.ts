import { Router, type Request, type Response } from 'express';
import {
  priceListParamsSchema,
  savePriceListBodySchema,
  saveQuoteColoursBodySchema,
} from '@vastu/contracts';
import { z } from 'zod';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { PriceListUseCases } from '../application/usecases/priceLists.usecase.js';

const TAG = ['Cubicle price lists'];
const security = [{ bearerAuth: [] }];
const any = z.object({}).passthrough();
for (const [method, path, summary] of [
  ['get', '/api/price-lists', 'Every price list and colour (Admin, Sales)'],
  ['post', '/api/price-lists', 'Add a price list (Admin)'],
  ['put', '/api/price-lists/{id}', 'Replace a price list (Admin)'],
  ['put', '/api/price-lists/colours', 'Replace the colour library (Admin)'],
  ['post', '/api/price-lists/colours/upload/sign', 'Ticket to upload a colour picture (Admin)'],
] as const)
  openApiRegistry.registerPath({
    method,
    path,
    tags: TAG,
    security,
    summary,
    responses: { 200: okResponse('OK', any) },
  });

export function buildPriceListsRouter(uc: PriceListUseCases): Router {
  const router = Router();
  router.use(authenticate);
  const staff = requireSection('proposals');
  const admin = requireRole('ADMIN');
  const reply =
    (run: (req: Request) => Promise<unknown>, message = 'OK', status = 200) =>
    asyncHandler(async (req: Request, res: Response) => {
      sendSuccess(req, res, await run(req), message, status);
    });

  router.get(
    '/',
    staff,
    reply(async () => ({
      lists: await uc.list(),
      colours: await uc.colours(),
      terms: await uc.terms(),
    })),
  );
  router.post(
    '/',
    admin,
    validate({ body: savePriceListBodySchema }),
    reply((req) => uc.create(req.body), 'Price list added.', 201),
  );
  router.put(
    '/colours',
    admin,
    validate({ body: saveQuoteColoursBodySchema }),
    reply(async (req) => ({ colours: await uc.saveColours(req.body.colours) }), 'Colours saved.'),
  );
  router.post(
    '/colours/upload/sign',
    admin,
    reply(async () => uc.signColourUpload()),
  );
  router.put(
    '/:id',
    admin,
    validate({ params: priceListParamsSchema, body: savePriceListBodySchema }),
    reply((req) => uc.update(String(req.params['id']), req.body), 'Price list saved.'),
  );
  return router;
}
