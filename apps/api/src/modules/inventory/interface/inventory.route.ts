import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  createPoBodySchema,
  listPoQuerySchema,
  listReceiptsQuerySchema,
  poPageSchema,
  poParamsSchema,
  stockRegisterQuerySchema,
  stockReportQuerySchema,
  stockReportSchema,
  rackBoardSchema,
  stockAnalyticsQuerySchema,
  stockAnalyticsSchema,
  createTransferBodySchema,
  transferSchema,
  listTransfersQuerySchema,
  transfersPageSchema,
  salesOrderSchema,
  soPageSchema,
  soParamsSchema,
  listSoQuerySchema,
  createSoBodySchema,
  updateSoBodySchema,
  deliverySchema,
  deliveriesPageSchema,
  deliveryParamsSchema,
  listDeliveriesQuerySchema,
  validateDeliveryBodySchema,
  offcutPreviewBodySchema,
  offcutPreviewSchema,
  purchaseOrderSchema,
  receiptParamsSchema,
  receiptSchema,
  receiptsPageSchema,
  updatePoBodySchema,
  validateReceiptBodySchema,
  catalogVariantQuerySchema,
  inventoryOptionsSchema,
  vendorOverviewSchema,
  vendorParamsSchema,
  catalogVariantSchema,
  countStockBodySchema,
  createDamageBodySchema,
  damageParamsSchema,
  damagesPageSchema,
  listDamagesQuerySchema,
  createProductBodySchema,
  markCuttableBodySchema,
  unmarkCuttableBodySchema,
  unmarkCuttableResultSchema,
  listProductsQuerySchema,
  paginationQuerySchema,
  productParamsSchema,
  productSchema,
  productsPageSchema,
  MAX_STOCK_IMPORT_BYTES,
  stockImportPreviewSchema,
  stockImportResultSchema,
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
  createReturnBodySchema,
  listReturnsQuerySchema,
  returnFiltersQuerySchema,
  returnFiltersSchema,
  returnOrdersQuerySchema,
  returnOrderSchema,
  returnableQuerySchema,
  returnableSchema,
  returnsPageSchema,
  returnParamsSchema,
  stockReturnSchema,
  createCutPiecesBodySchema,
  cutPieceParamsSchema,
  cutPieceSchema,
  cutPiecesPageSchema,
  cuttableSizeSchema,
  listCutPiecesQuerySchema,
  moveCutPieceBodySchema,
  removeCutPieceBodySchema,
  recutPieceBodySchema,
  correctCutPieceBodySchema,
  cutPlanQuerySchema,
} from '@vastu/contracts';
import { requireAnySection, requireSection } from '@/shared/access/permissions.js';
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

doc('get', '/api/inventory/receipts/filters', 'Vendors, projects and products that appear in receipts', {}, { 200: okResponse('Filter choices', returnFiltersSchema) });
doc('get', '/api/inventory/deliveries/filters', 'Customers, projects and products that appear in deliveries', {}, { 200: okResponse('Filter choices', returnFiltersSchema) });
doc('get', '/api/inventory/returns', 'Returns from customers and to vendors', { query: listReturnsQuerySchema }, { 200: okResponse('A page of returns', returnsPageSchema) });
doc('get', '/api/inventory/returns/filters', 'Customers, projects and products that appear in returns', { query: returnFiltersQuerySchema }, { 200: okResponse('Filter choices', returnFiltersSchema) });
doc('get', '/api/inventory/returns/orders', 'Orders something can be returned against', { query: returnOrdersQuerySchema }, { 200: okResponse('Orders', returnOrderSchema.array()) });
doc('get', '/api/inventory/returns/returnable', 'What can still be returned on one order', { query: returnableQuerySchema }, { 200: okResponse('The lines', returnableSchema), 404: errorResponse('Not found') });
doc('post', '/api/inventory/returns', 'Record a return', { body: json(createReturnBodySchema) }, { 201: okResponse('The return', stockReturnSchema), 409: errorResponse('Not enough free stock') });
doc('post', '/api/inventory/returns/{returnId}/cancel', 'Cancel a wrong return and put the stock back', { params: returnParamsSchema }, { 200: okResponse('The return', stockReturnSchema), 409: errorResponse('Cannot be cancelled') });

doc('get', '/api/inventory/cut-pieces', 'Leftover lengths', { query: listCutPiecesQuerySchema }, { 200: okResponse('A page of pieces', cutPiecesPageSchema) });
doc('get', '/api/inventory/cut-pieces/sizes', 'Sizes that can be cut, with where full bars are free', {}, { 200: okResponse('Sizes', cuttableSizeSchema.array()) });
doc('post', '/api/inventory/cut-pieces', 'Save pieces: cut from stock, left from a delivery, or already lying around', { body: json(createCutPiecesBodySchema) }, { 201: okResponse('The pieces', cutPieceSchema.array()), 409: errorResponse('No free bar') });
doc('post', '/api/inventory/cut-pieces/{pieceId}/cut', 'Cut from a piece: used up, or split off as new pieces', { params: cutPieceParamsSchema, body: json(recutPieceBodySchema) }, { 200: okResponse('The piece', cutPieceSchema) });
doc('post', '/api/inventory/cut-pieces/{pieceId}/remove', 'Remove a piece, saying why', { params: cutPieceParamsSchema, body: json(removeCutPieceBodySchema) }, { 200: okResponse('The piece', cutPieceSchema) });
doc('post', '/api/inventory/cut-pieces/{pieceId}/move', 'Keep a piece elsewhere', { params: cutPieceParamsSchema, body: json(moveCutPieceBodySchema) }, { 200: okResponse('The piece', cutPieceSchema) });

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

doc('get', '/api/inventory/products/import/template', 'The Excel template for bulk stock import', {}, { 200: { description: 'An .xlsx file' } });
doc('post', '/api/inventory/products/import/preview', 'What an Excel file would add (the file is the body, application/octet-stream)', {}, { 200: okResponse('Preview', stockImportPreviewSchema) });
doc('post', '/api/inventory/products/import', 'Add up to 40 products from the file; send it again while `remaining` is above 0', {}, { 200: okResponse('What was added', stockImportResultSchema) });
doc('get', '/api/inventory/products', 'List products', { query: listProductsQuerySchema }, {
  200: okResponse('A page of products', productsPageSchema),
});
doc('post', '/api/inventory/products/not-cuttable', 'Stop selling products in cut lengths; those still being cut are skipped', { body: json(unmarkCuttableBodySchema) }, { 200: okResponse('What changed', unmarkCuttableResultSchema) });
doc('post', '/api/inventory/products/cuttable', 'Mark products as sold in cut lengths, with the length of each size', { body: json(markCuttableBodySchema) }, { 200: okResponse('How many were marked', z.object({ marked: z.number() })), 400: errorResponse('A size has no length') });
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
doc('get', '/api/inventory/vendors/{vendorId}/overview', 'What one vendor has sold us: totals and prices over time', { params: vendorParamsSchema }, { 200: okResponse('The overview', vendorOverviewSchema), 404: errorResponse('Not found') });
doc('get', '/api/inventory/options', 'Which Settings switches shape the Inventory screens', {}, { 200: okResponse('Switches', inventoryOptionsSchema) });
doc('get', '/api/inventory/catalog', 'Variants to pick from', { query: catalogVariantQuerySchema }, {
  200: okResponse('Variants', catalogVariantSchema.array()),
});

doc('get', '/api/inventory/purchase-orders', 'List purchase orders', { query: listPoQuerySchema }, { 200: okResponse('A page of orders', poPageSchema) });
doc('post', '/api/inventory/purchase-orders', 'Make a purchase quotation (RFQ)', { body: json(createPoBodySchema) }, { 201: okResponse('The order', purchaseOrderSchema) });
doc('get', '/api/inventory/purchase-orders/{poId}', 'One purchase order', { params: poParamsSchema }, { 200: okResponse('The order', purchaseOrderSchema), 404: errorResponse('Not found') });
doc('patch', '/api/inventory/purchase-orders/{poId}', 'Edit a quotation', { params: poParamsSchema, body: json(updatePoBodySchema) }, { 200: okResponse('The order', purchaseOrderSchema), 409: errorResponse('Already confirmed') });
doc('post', '/api/inventory/purchase-orders/{poId}/confirm', 'Confirm a quotation; makes its receipt', { params: poParamsSchema }, { 200: okResponse('The order', purchaseOrderSchema), 409: errorResponse('Not a quotation') });
doc('post', '/api/inventory/purchase-orders/{poId}/cancel', 'Cancel an order and its waiting receipts', { params: poParamsSchema }, { 200: okResponse('The order', purchaseOrderSchema) });
doc('get', '/api/inventory/receipts', 'List receipts', { query: listReceiptsQuerySchema }, { 200: okResponse('A page of receipts', receiptsPageSchema) });
doc('get', '/api/inventory/receipts/{receiptId}', 'One receipt', { params: receiptParamsSchema }, { 200: okResponse('The receipt', receiptSchema) });
doc('post', '/api/inventory/receipts/{receiptId}/validate', 'Put received goods into stock (partial leaves a backorder)', { params: receiptParamsSchema, body: json(validateReceiptBodySchema) }, { 200: okResponse('The receipt', receiptSchema), 409: errorResponse('Already done') });
doc('get', '/api/inventory/damages', 'Damaged goods: warehouse entries and damaged customer returns', { query: listDamagesQuerySchema }, { 200: okResponse('A page of damaged goods', damagesPageSchema) });
doc('post', '/api/inventory/damages', 'Write off damaged stock from a location', { body: json(createDamageBodySchema) }, { 201: { description: 'Recorded' } });
doc('post', '/api/inventory/damages/{damageId}/undo', 'Put a wrongly recorded damage back into stock', { params: damageParamsSchema }, { 200: { description: 'Undone' } });
doc('get', '/api/inventory/report/register', 'The month as an Excel register: opening, added, less and closing, day by day', { query: stockRegisterQuerySchema }, { 200: { description: 'An .xlsx file' } });
doc('get', '/api/inventory/report', 'Stock report: opening, in, out, closing, free, incoming, outgoing, forecast', { query: stockReportQuerySchema }, { 200: okResponse('The report', stockReportSchema) });
doc('get', '/api/inventory/rack-board', 'Rack view: every warehouse, its locations and what is in each', {}, { 200: okResponse('The board', rackBoardSchema) });
doc('get', '/api/inventory/analytics', 'Stock analytics: value, low/out, movement, top movers, ageing. Rupees are null for roles that may not see payments', { query: stockAnalyticsQuerySchema }, { 200: okResponse('The figures', stockAnalyticsSchema) });
doc('get', '/api/inventory/transfers', 'List moves between locations', { query: listTransfersQuerySchema }, { 200: okResponse('A page of moves', transfersPageSchema) });
doc('post', '/api/inventory/transfers', 'Move stock from one location to another', { body: json(createTransferBodySchema) }, { 201: okResponse('The move', transferSchema), 409: errorResponse('Not enough free stock') });
doc('get', '/api/inventory/sales-orders', 'List sales orders', { query: listSoQuerySchema }, { 200: okResponse('A page of orders', soPageSchema) });
doc('post', '/api/inventory/sales-orders', 'Make a sales quotation', { body: json(createSoBodySchema) }, { 201: okResponse('The order', salesOrderSchema) });
doc('get', '/api/inventory/sales-orders/{soId}', 'One sales order', { params: soParamsSchema }, { 200: okResponse('The order', salesOrderSchema), 404: errorResponse('Not found') });
doc('patch', '/api/inventory/sales-orders/{soId}', 'Edit a quotation', { params: soParamsSchema, body: json(updateSoBodySchema) }, { 200: okResponse('The order', salesOrderSchema), 409: errorResponse('Already confirmed') });
doc('post', '/api/inventory/sales-orders/{soId}/confirm', 'Confirm; makes its delivery and sets stock aside', { params: soParamsSchema }, { 200: okResponse('The order', salesOrderSchema), 409: errorResponse('Not a quotation') });
doc('post', '/api/inventory/sales-orders/{soId}/cancel', 'Cancel an order and give its stock back', { params: soParamsSchema }, { 200: okResponse('The order', salesOrderSchema) });
doc('get', '/api/inventory/deliveries', 'List deliveries', { query: listDeliveriesQuerySchema }, { 200: okResponse('A page of deliveries', deliveriesPageSchema) });
doc('get', '/api/inventory/deliveries/{deliveryId}', 'One delivery', { params: deliveryParamsSchema }, { 200: okResponse('The delivery', deliverySchema) });
doc('post', '/api/inventory/deliveries/{deliveryId}/offcuts', 'Sheet leftovers this much would leave (changes nothing)', { params: deliveryParamsSchema, body: json(offcutPreviewBodySchema) }, { 200: okResponse('Per line', offcutPreviewSchema.array()) });
doc('post', '/api/inventory/deliveries/{deliveryId}/validate', 'Send out what is set aside (short leaves a backorder)', { params: deliveryParamsSchema, body: json(validateDeliveryBodySchema) }, { 200: okResponse('The delivery', deliverySchema), 409: errorResponse('Already done') });
doc('post', '/api/inventory/deliveries/{deliveryId}/cancel', 'Cancel a waiting delivery', { params: deliveryParamsSchema }, { 200: okResponse('The delivery', deliverySchema) });
doc('post', '/api/inventory/receipts/{receiptId}/cancel', 'Cancel a waiting receipt', { params: receiptParamsSchema }, { 200: okResponse('The receipt', receiptSchema) });

export interface InventoryControllers {
  listCutPieces: RequestHandler;
  cuttableSizes: RequestHandler;
  createCutPieces: RequestHandler;
  recutPiece: RequestHandler;
  correctCutPiece: RequestHandler;
  cutPlan: RequestHandler;
  removeCutPiece: RequestHandler;
  moveCutPiece: RequestHandler;
  listReturns: RequestHandler;
  returnFilters: RequestHandler;
  returnOrders: RequestHandler;
  returnable: RequestHandler;
  createReturn: RequestHandler;
  cancelReturn: RequestHandler;
  receiptFilters: RequestHandler;
  deliveryFilters: RequestHandler;
  listMasters: RequestHandler;
  createMaster: RequestHandler;
  updateMaster: RequestHandler;
  listProducts: RequestHandler;
  createProduct: RequestHandler;
  markCuttable: RequestHandler;
  unmarkCuttable: RequestHandler;
  uploadTicket: RequestHandler;
  importTemplate: RequestHandler;
  importPreview: RequestHandler;
  importStock: RequestHandler;
  discardUpload: RequestHandler;
  getProduct: RequestHandler;
  updateProduct: RequestHandler;
  moves: RequestHandler;
  stockAt: RequestHandler;
  count: RequestHandler;
  listDamages: RequestHandler;
  createDamage: RequestHandler;
  undoDamage: RequestHandler;
  undoCutDamage: RequestHandler;
  catalog: RequestHandler;
  options: RequestHandler;
  vendorOverview: RequestHandler;
  downloadPo: RequestHandler;
  downloadSo: RequestHandler;
  downloadReport: RequestHandler;
  downloadRegister: RequestHandler;
  downloadVendor: RequestHandler;
  listPo: RequestHandler;
  createPo: RequestHandler;
  getPo: RequestHandler;
  updatePo: RequestHandler;
  confirmPo: RequestHandler;
  cancelPo: RequestHandler;
  listReceipts: RequestHandler;
  getReceipt: RequestHandler;
  validateReceipt: RequestHandler;
  cancelReceipt: RequestHandler;
  report: RequestHandler;
  listTransfers: RequestHandler;
  createTransfer: RequestHandler;
  listSo: RequestHandler;
  createSo: RequestHandler;
  getSo: RequestHandler;
  updateSo: RequestHandler;
  confirmSo: RequestHandler;
  cancelSo: RequestHandler;
  listDeliveries: RequestHandler;
  projectStatus: RequestHandler;
  getDelivery: RequestHandler;
  validateDelivery: RequestHandler;
  offcutPreview: RequestHandler;
  cancelDelivery: RequestHandler;
  rackBoard: RequestHandler;
  analytics: RequestHandler;
}

export function buildInventoryRouter(c: InventoryControllers): Router {
  const router = Router();
  router.use(authenticate);
  const view = requireSection('stocks');
  const edit = requireSection('stocks', 'EDIT');
  // Anyone working the project's to-dos; membership is checked in the service.
  router.get('/project-orders/:projectId', requireSection('todos'), c.projectStatus);
  // Warehouse work has no money in it, and each job has its own section. Stocks opens them all.
  const WAREHOUSE = ['stocks', 'warehouse', 'receipts', 'deliveries', 'moves'] as const;
  const anyWarehouse = requireAnySection(WAREHOUSE);
  const stockView = requireAnySection(['stocks', 'warehouse']);
  const receiptsView = requireAnySection(['stocks', 'receipts']);
  const receiptsEdit = requireAnySection(['stocks', 'receipts'], 'EDIT');
  const deliveriesView = requireAnySection(['stocks', 'deliveries']);
  const deliveriesEdit = requireAnySection(['stocks', 'deliveries'], 'EDIT');
  const movesView = requireAnySection(['stocks', 'moves']);
  const movesEdit = requireAnySection(['stocks', 'moves'], 'EDIT');
  const WAREHOUSE_KINDS = ['location', 'warehouse', 'category', 'unit'];
  // GST slabs feed every GST dropdown (quotations too), so any signed-in staff may read them.
  const readMasters: RequestHandler = (req, res, next) => {
    const kind = String(req.query['kind']);
    if (kind === 'gst') return next();
    return WAREHOUSE_KINDS.includes(kind) ? anyWarehouse(req, res, next) : view(req, res, next);
  };
  router.get('/masters', readMasters, validate({ query: listMastersQuerySchema }), c.listMasters);
  router.post('/masters', edit, validate({ body: createMasterBodySchema }), c.createMaster);
  router.patch(
    '/masters/:masterId',
    edit,
    validate({ params: masterParamsSchema, body: updateMasterBodySchema }),
    c.updateMaster,
  );
  const p = validate({ params: productParamsSchema });
  router.use(['/products', '/stock', '/options', '/vendors', '/purchase-orders', '/sales-orders', '/analytics'], view);
  router.use('/catalog', anyWarehouse);
  router.use(['/report', '/rack-board'], stockView);
  router.use('/damages', stockView);
  router.get('/damages', validate({ query: listDamagesQuerySchema }), c.listDamages);
  router.post('/damages', edit, validate({ body: createDamageBodySchema }), c.createDamage);
  router.post('/damages/:damageId/undo', edit, validate({ params: damageParamsSchema }), c.undoDamage);
  router.use('/receipts', receiptsView);
  router.use('/returns', requireAnySection(['stocks', 'receipts', 'deliveries']));
  router.use('/deliveries', deliveriesView);
  router.use('/cut-pieces', requireAnySection(['stocks', 'warehouse', 'deliveries']));
  const piecesEdit = requireAnySection(['stocks', 'warehouse'], 'EDIT');
  router.get('/cut-pieces', validate({ query: listCutPiecesQuerySchema }), c.listCutPieces);
  router.get('/cut-pieces/sizes', c.cuttableSizes);
  router.post('/cut-pieces', requireAnySection(['stocks', 'warehouse', 'deliveries'], 'EDIT'), validate({ body: createCutPiecesBodySchema }), c.createCutPieces);
  router.post('/cut-pieces/:pieceId/cut', piecesEdit, validate({ params: cutPieceParamsSchema, body: recutPieceBodySchema }), c.recutPiece);
  router.post('/cut-pieces/:pieceId/correct', piecesEdit, validate({ params: cutPieceParamsSchema, body: correctCutPieceBodySchema }), c.correctCutPiece);
  router.post('/cut-pieces/:pieceId/remove', piecesEdit, validate({ params: cutPieceParamsSchema, body: removeCutPieceBodySchema }), c.removeCutPiece);
  router.post('/cut-pieces/:pieceId/undo-damage', piecesEdit, validate({ params: cutPieceParamsSchema }), c.undoCutDamage);
  router.post('/cut-pieces/:pieceId/move', piecesEdit, validate({ params: cutPieceParamsSchema, body: moveCutPieceBodySchema }), c.moveCutPiece);
  router.use('/transfers', movesView);
  // The Excel file is the request body.
  const sheet = express.raw({ type: 'application/octet-stream', limit: MAX_STOCK_IMPORT_BYTES });
  router.get('/products/import/template', edit, c.importTemplate);
  router.post('/products/import/preview', edit, sheet, c.importPreview);
  router.post('/products/import', edit, sheet, c.importStock);
  router.get('/products', validate({ query: listProductsQuerySchema }), c.listProducts);
  router.post('/products', edit, validate({ body: createProductBodySchema }), c.createProduct);
  router.post('/products/not-cuttable', edit, validate({ body: unmarkCuttableBodySchema }), c.unmarkCuttable);
  router.post('/products/cuttable', edit, validate({ body: markCuttableBodySchema }), c.markCuttable);
  router.post('/products/upload-ticket', edit, c.uploadTicket);
  router.delete('/products/upload', edit, c.discardUpload);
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
  router.get('/options', c.options);
  router.get('/vendors/:vendorId/download', validate({ params: vendorParamsSchema }), c.downloadVendor);
  router.get('/purchase-orders/:poId/download', validate({ params: poParamsSchema }), c.downloadPo);
  router.get('/sales-orders/:soId/download', validate({ params: soParamsSchema }), c.downloadSo);
  router.get('/report/download', c.downloadReport);
  router.get('/report/register', validate({ query: stockRegisterQuerySchema }), c.downloadRegister);
  router.get('/vendors/:vendorId/overview', validate({ params: vendorParamsSchema }), c.vendorOverview);
  router.get('/catalog', validate({ query: catalogVariantQuerySchema }), c.catalog);
  const po = validate({ params: poParamsSchema });
  const rc = validate({ params: receiptParamsSchema });
  router.get('/purchase-orders', validate({ query: listPoQuerySchema }), c.listPo);
  router.post('/purchase-orders', edit, validate({ body: createPoBodySchema }), c.createPo);
  router.get('/purchase-orders/:poId', po, c.getPo);
  router.patch('/purchase-orders/:poId', edit, validate({ params: poParamsSchema, body: updatePoBodySchema }), c.updatePo);
  router.post('/purchase-orders/:poId/confirm', edit, po, c.confirmPo);
  router.post('/purchase-orders/:poId/cancel', edit, po, c.cancelPo);
  router.get('/receipts', validate({ query: listReceiptsQuerySchema }), c.listReceipts);
  router.get('/receipts/filters', c.receiptFilters);
  router.get('/receipts/:receiptId', rc, c.getReceipt);
  router.post('/receipts/:receiptId/validate', receiptsEdit, validate({ params: receiptParamsSchema, body: validateReceiptBodySchema }), c.validateReceipt);
  router.post('/receipts/:receiptId/cancel', receiptsEdit, rc, c.cancelReceipt);
  router.get('/report', validate({ query: stockReportQuerySchema }), c.report);
  router.get('/rack-board', c.rackBoard);
  router.get('/analytics', validate({ query: stockAnalyticsQuerySchema }), c.analytics);
  router.get('/returns', validate({ query: listReturnsQuerySchema }), c.listReturns);
  router.get('/returns/filters', validate({ query: returnFiltersQuerySchema }), c.returnFilters);
  router.get('/returns/orders', validate({ query: returnOrdersQuerySchema }), c.returnOrders);
  router.get('/returns/returnable', validate({ query: returnableQuerySchema }), c.returnable);
  router.post('/returns', validate({ body: createReturnBodySchema }), c.createReturn);
  router.post('/returns/:returnId/cancel', validate({ params: returnParamsSchema }), c.cancelReturn);
  router.get('/transfers', validate({ query: listTransfersQuerySchema }), c.listTransfers);
  router.post('/transfers', movesEdit, validate({ body: createTransferBodySchema }), c.createTransfer);
  const so = validate({ params: soParamsSchema });
  const dl = validate({ params: deliveryParamsSchema });
  router.get('/sales-orders', validate({ query: listSoQuerySchema }), c.listSo);
  router.post('/sales-orders', edit, validate({ body: createSoBodySchema }), c.createSo);
  // Before `/:soId`, which would swallow it.
  router.get('/sales-orders/cut-plan', validate({ query: cutPlanQuerySchema }), c.cutPlan);
  router.get('/sales-orders/:soId', so, c.getSo);
  router.patch('/sales-orders/:soId', edit, validate({ params: soParamsSchema, body: updateSoBodySchema }), c.updateSo);
  router.post('/sales-orders/:soId/confirm', edit, so, c.confirmSo);
  router.post('/sales-orders/:soId/cancel', edit, so, c.cancelSo);
  router.get('/deliveries', validate({ query: listDeliveriesQuerySchema }), c.listDeliveries);
  router.get('/deliveries/filters', c.deliveryFilters);
  router.get('/deliveries/:deliveryId', dl, c.getDelivery);
  router.post('/deliveries/:deliveryId/offcuts', deliveriesEdit, validate({ params: deliveryParamsSchema, body: offcutPreviewBodySchema }), c.offcutPreview);
  router.post('/deliveries/:deliveryId/validate', deliveriesEdit, validate({ params: deliveryParamsSchema, body: validateDeliveryBodySchema }), c.validateDelivery);
  router.post('/deliveries/:deliveryId/cancel', deliveriesEdit, dl, c.cancelDelivery);
  return router;
}
