import { Router } from 'express';
import { z } from 'zod';
import {
  STAFF_ROLES,
  createProductTypeBodySchema,
  productTypeParamsSchema,
  productTypeSchema,
  updateProductTypeBodySchema,
} from '@vastu/contracts';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { requireRole } from '@/shared/http/authorize.middleware.js';
import { requireSection } from '@/shared/access/permissions.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';
import type { ProductTypeService } from '../application/usecases/productTypes.usecases.js';

const TAG = ['Settings'];
const security = [{ bearerAuth: [] }];
const list = z.array(productTypeSchema);
const body = (schema: z.ZodTypeAny) => ({ body: { content: { 'application/json': { schema } } } });
const responses = { 200: okResponse('Every product type, archived ones too', list) };

openApiRegistry.registerPath({ method: 'get', path: '/api/product-types', tags: TAG, security, summary: 'The product types (any staff)', responses });
openApiRegistry.registerPath({ method: 'post', path: '/api/product-types', tags: TAG, security, summary: 'Add a product type (Settings)', request: body(createProductTypeBodySchema), responses });
openApiRegistry.registerPath({ method: 'patch', path: '/api/product-types/{key}', tags: TAG, security, summary: 'Rename or archive a product type (Settings)', request: { params: productTypeParamsSchema, ...body(updateProductTypeBodySchema) }, responses });

export function buildProductTypesRouter(types: ProductTypeService): Router {
  const router = Router();
  router.use(authenticate);
  router.get(
    '/',
    requireRole(...STAFF_ROLES),
    asyncHandler(async (req, res) => sendSuccess(req, res, await types.list())),
  );
  router.post(
    '/',
    requireSection('settings', 'EDIT'),
    validate({ body: createProductTypeBodySchema }),
    asyncHandler(async (req, res) => sendSuccess(req, res, await types.create((req.body as { name: string }).name))),
  );
  router.patch(
    '/:key',
    requireSection('settings', 'EDIT'),
    validate({ params: productTypeParamsSchema, body: updateProductTypeBodySchema }),
    asyncHandler(async (req, res) => sendSuccess(req, res, await types.update(req.params['key'] as string, req.body))),
  );
  return router;
}
