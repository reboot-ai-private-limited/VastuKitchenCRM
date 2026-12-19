import { Router, type RequestHandler } from 'express';
import type { z } from 'zod';
import {
  catalogVariantQuerySchema,
  catalogVariantSchema,
  countStockBodySchema,
  createProductBodySchema,
  listProductsQuerySchema,
  paginationQuerySchema,
  productParamsSchema,
  productSchema,
  productsPageSchema,
  stockAtLocationSchema,
  stockMoveSchema,
  stockMovesPageSchema,
  updateProductBodySchema,
  uploadTicketSchema,
  createMasterBodySchema,
  listMastersQuerySchema,
  masterParamsSchema,
  masterSchema,
  mastersPageSchema,
  updateMasterBodySchema,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const doc = (
  method: 'get' | 'post' | 'patch',
  path: string,
  summary: string,
  request: Record<string, unknown>,
  responses: Record<string | number, unknown>,
) =>
  openApiRegistry.registerPath({
    method,
    path,
    tags: ['Inventory'],
    security: [{ bearerAuth: [] }],
    summary,
    request,
    responses,
  } as never);

doc('get', '/api/inventory/masters', 'List one kind of master', { query: listMastersQuerySchema }, {
  200: okResponse('A page of entries', mastersPageSchema),
});
doc('post', '/api/inventory/masters', 'Add a master entry', { body: json(createMasterBodySchema) }, {
  201: okResponse('The entry', masterSchema),
  409: errorResponse('Already exists'),
});
doc(
  'patch',
  '/api/inventory/masters/{masterId}',
  'Edit, archive or restore a master entry',
  { params: masterParamsSchema, body: json(updateMasterBodySchema) },
  { 200: okResponse('The entry', masterSchema), 404: errorResponse('Not found') },
);

doc('get', '/api/inventory/products', 'List products', { query: listProductsQuerySchema }, {
  200: okResponse('A page of products', productsPageSchema),
});
doc('post', '/api/inventory/products', 'Add a product with its variants', { body: json(createProductBodySchema) }, {
  201: okResponse('The product', productSchema),
  409: errorResponse('A variant code is already used'),
});
doc('post', '/api/inventory/products/upload-ticket', 'A signed ticket to upload a product picture', {}, {
  200: okResponse('The ticket', uploadTicketSchema),
});
doc('get', '/api/inventory/products/{productId}', 'One product', { params: productParamsSchema }, {
  200: okResponse('The product', productSchema),
  404: errorResponse('Not found'),
});
doc(
  'patch',
  '/api/inventory/products/{productId}',
  'Edit, archive or restore a product and its variants',
  { params: productParamsSchema, body: json(updateProductBodySchema) },
  { 200: okResponse('The product', productSchema), 409: errorResponse('A variant code is already used') },
);
doc('get', '/api/inventory/products/{productId}/moves', 'Stock history of a product', {
  params: productParamsSchema,
  query: paginationQuerySchema,
}, { 200: okResponse('A page of moves', stockMovesPageSchema) });
doc('get', '/api/inventory/products/{productId}/stock', 'Where a product is kept', { params: productParamsSchema }, {
  200: okResponse('Quantity per location', stockAtLocationSchema.array()),
});
doc('post', '/api/inventory/stock/count', 'Record a recount of one variant in one location', { body: json(countStockBodySchema) }, {
  201: okResponse('The correction (null if nothing changed)', stockMoveSchema.nullable()),
});
doc('get', '/api/inventory/catalog', 'Variants to pick from', { query: catalogVariantQuerySchema }, {
  200: okResponse('Variants', catalogVariantSchema.array()),
});

export interface InventoryControllers {
  listMasters: RequestHandler;
  createMaster: RequestHandler;
  updateMaster: RequestHandler;
  listProducts: RequestHandler;
  createProduct: RequestHandler;
  uploadTicket: RequestHandler;
  getProduct: RequestHandler;
  updateProduct: RequestHandler;
  moves: RequestHandler;
  stockAt: RequestHandler;
  count: RequestHandler;
  catalog: RequestHandler;
}

export function buildInventoryRouter(c: InventoryControllers): Router {
  const router = Router();
  router.use(authenticate);
  const view = requireSection('stocks');
  const edit = requireSection('stocks', 'EDIT');
  // GST slabs feed every GST dropdown (quotations too), so any signed-in staff may read them.
  const readMasters: RequestHandler = (req, res, next) =>
    req.query['kind'] === 'gst' ? next() : view(req, res, next);
  router.get('/masters', readMasters, validate({ query: listMastersQuerySchema }), c.listMasters);
  router.post('/masters', edit, validate({ body: createMasterBodySchema }), c.createMaster);
  router.patch(
    '/masters/:masterId',
    edit,
    validate({ params: masterParamsSchema, body: updateMasterBodySchema }),
    c.updateMaster,
  );
  const p = validate({ params: productParamsSchema });
  router.use(['/products', '/stock', '/catalog'], view);
  router.get('/products', validate({ query: listProductsQuerySchema }), c.listProducts);
  router.post('/products', edit, validate({ body: createProductBodySchema }), c.createProduct);
  router.post('/products/upload-ticket', edit, c.uploadTicket);
  router.get('/products/:productId', p, c.getProduct);
  router.patch(
    '/products/:productId',
    edit,
    validate({ params: productParamsSchema, body: updateProductBodySchema }),
    c.updateProduct,
  );
  router.get('/products/:productId/moves', p, validate({ query: paginationQuerySchema }), c.moves);
  router.get('/products/:productId/stock', p, c.stockAt);
  router.post('/stock/count', edit, validate({ body: countStockBodySchema }), c.count);
  router.get('/catalog', validate({ query: catalogVariantQuerySchema }), c.catalog);
  return router;
}
