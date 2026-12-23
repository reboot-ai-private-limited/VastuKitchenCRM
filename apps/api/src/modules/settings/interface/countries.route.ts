import { Router } from 'express';
import { z } from 'zod';
import {
  countryParamsSchema,
  countrySchema,
  createCountryBodySchema,
  updateCountryBodySchema,
  type CreateCountryBodyDto,
  type UpdateCountryBodyDto,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { CountryService } from '../application/usecases/countries.usecases.js';

const TAG = ['Settings'];
const security = [{ bearerAuth: [] }];
const body = (schema: z.ZodTypeAny) => ({ body: { content: { 'application/json': { schema } } } });
const responses = { 200: okResponse('Every country, archived ones too', z.array(countrySchema)) };

openApiRegistry.registerPath({ method: 'get', path: '/api/countries', tags: TAG, summary: 'Countries and their dial codes (public: sign-in forms need them)', responses });
openApiRegistry.registerPath({ method: 'post', path: '/api/countries', tags: TAG, security, summary: 'Add a country (Settings)', request: body(createCountryBodySchema), responses });
openApiRegistry.registerPath({ method: 'patch', path: '/api/countries/{code}', tags: TAG, security, summary: 'Rename or archive a country (Settings)', request: { params: countryParamsSchema, ...body(updateCountryBodySchema) }, responses });

export function buildCountriesRouter(countries: CountryService): Router {
  const router = Router();
  router.get(
    '/',
    asyncHandler(async (req, res) => sendSuccess(req, res, await countries.list())),
  );
  router.post(
    '/',
    authenticate,
    requireSection('settings', 'EDIT'),
    validate({ body: createCountryBodySchema }),
    asyncHandler(async (req, res) =>
      sendSuccess(req, res, await countries.create(req.body as CreateCountryBodyDto)),
    ),
  );
  router.patch(
    '/:code',
    authenticate,
    requireSection('settings', 'EDIT'),
    validate({ params: countryParamsSchema, body: updateCountryBodySchema }),
    asyncHandler(async (req, res) =>
      sendSuccess(
        req,
        res,
        await countries.update(req.params['code'] as string, req.body as UpdateCountryBodyDto),
      ),
    ),
  );
  return router;
}
