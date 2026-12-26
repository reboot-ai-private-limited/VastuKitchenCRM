import { AFTER_CLEARANCE_ROLES, type RoleName, type CutSize, leftoversOf} from '@vastu/contracts';
import type { Request, RequestHandler, Router } from 'express';
import type {
  ListMastersQueryDto,
  ListPoQueryDto,
  ListProductsQueryDto,
  ListReceiptsQueryDto,
  ListSoQueryDto,
  ListDeliveriesQueryDto,
  StockReportQueryDto,
  StockAnalyticsQueryDto,
  ListReturnsQueryDto,
  ListDamagesQueryDto,
  ReturnKind,
  ReturnOrdersQueryDto,
  ReturnableQueryDto,
  ListCutPiecesQueryDto,
  CutPlanQueryDto,
} from '@vastu/contracts';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ProjectLookup } from './application/usecases/projectLookup.js';
import { LegacyStocks } from './application/legacyStocks.js';
import { ReturnService } from './application/usecases/returns.usecases.js';
import { MongoReturnRepository } from './infrastructure/mongoReturn.adapter.js';
import { planCuts } from './domain/cutPlan.js';
import { CutPieceService } from './application/usecases/cutPieces.usecases.js';
import { MongoCutPieceRepository } from './infrastructure/mongoCutPiece.adapter.js';
import { PurchaseService } from './application/usecases/purchase.usecases.js';
import { ExportService, type ExportFormat } from './application/usecases/export.usecases.js';
import { renderTablePdf } from '@/shared/pdf/tablePdf.js';
import { InsightsService } from './application/usecases/insights.usecases.js';
import type { StockReportMovement, StockReportSort } from '@vastu/contracts';
import { ReportService } from './application/usecases/report.usecases.js';
import { TransferService } from './application/usecases/transfers.usecases.js';
import { MongoTransferRepository } from './infrastructure/mongoTransfer.adapter.js';
import { SalesService } from './application/usecases/sales.usecases.js';
import { MongoSalesRepository } from './infrastructure/mongoSales.adapter.js';
import { DamageService } from './application/usecases/damage.usecases.js';
import { MongoDamageRepository } from './infrastructure/mongoDamage.adapter.js';
import { MongoPurchaseRepository } from './infrastructure/mongoPurchase.adapter.js';
import { StockImportService } from './application/usecases/importStock.usecases.js';
import { readStockSheet, stockTemplate, registerSheet } from './infrastructure/stockSheet.js';
import { ProductService } from './application/usecases/products.usecases.js';
import { MongoProductRepository, MongoStockEngine } from './infrastructure/mongoProduct.adapter.js';
import {
  CreateMasterUseCase,
  ListMastersUseCase,
  UpdateMasterUseCase,
  toMasterDtos,
  type Actor,
} from './application/usecases/masters.usecases.js';
import { MongoMasterRepository } from './infrastructure/mongoMaster.adapter.js';
import type { InventoryPublicContract } from './inventory.public.js';
import { buildInventoryRouter } from './interface/inventory.route.js';

export interface InventoryContainer {
  contract: InventoryPublicContract;
  /** Creates the default GST slabs and units on a fresh database. Call once at start-up. */
  seedDefaults: () => Promise<void>;
  /** The old Stocks contract, served from Inventory (mobile app, assistant, quotation picker). */
  legacyStocks: StocksPublicContract;
  /** Mounted at `/api/inventory`. */
  buildRouter: () => Router;
}

export interface InventoryDeps {
  audit: AuditPublicContract;
  identity: IdentityPublicContract;
  storage: StoragePort;
  settings: SettingsPublicContract;
  /** Stock was moved, reserved or freed for these products. Never throws into the caller. */
  onStockMoved?: (variantIds: string[]) => Promise<void>;
  /** Projects are built after inventory, so this is wired late. */
  projects?: ProjectLookup;
  /** Is a BOQ without orders asking for cut lengths of these sizes? BOQ is built later, so wired late. */
  cutPlanned?: (variantIds: string[]) => Promise<boolean>;
}

const actorOf = (req: Request): Actor => {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub, role: req.user.role };
};
/** Dispatch and Installation see a project's deliveries only once its payment is cleared. */
const waitsForPayment = (req: Request): boolean => AFTER_CLEARANCE_ROLES.includes(actorOf(req).role as RoleName);

const pageOf = (q: { page: number; pageSize: number }, total: number) => ({
  page: q.page,
  pageSize: q.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
});

export function buildInventoryContainer(deps: InventoryDeps): InventoryContainer {
  const masters = new MongoMasterRepository();
  const listMasters = new ListMastersUseCase(masters);
  const createMaster = new CreateMasterUseCase(masters, deps.audit);
  // `products` is built below; this only runs on a request.
  const updateMaster = new UpdateMasterUseCase(masters, deps.audit, (actor, unitId) => products.followUnit(actor, unitId));

  const productRepo = new MongoProductRepository();
  const engine = new MongoStockEngine();
  const users = {
    find: async (ids: string[]) =>
      ids.length === 0
        ? []
        : (await deps.identity.getUserSummaries(ids)).map((u) => ({ id: u.id, name: u.name })),
  };
  const now = () => new Date();
  const damageRepo = new MongoDamageRepository();
  const products = new ProductService({
    pictureInUse: (publicId) => damageRepo.photoInUse(publicId),
    cutInUse: async (ids) =>
      (await cutRepo.availableFor(ids, 0)).length > 0 || (await salesRepo.hasOpenCutLines(ids)) || !!(await deps.cutPlanned?.(ids)),
    products: productRepo,
    masters,
    engine,
    storage: deps.storage,
    users,
    audit: deps.audit,
    now,
  });
  const stockImport = new StockImportService({ products, repo: productRepo, masters, createMaster, engine, now });
  const sheetOf = (req: Request) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw AppError.badRequest('Choose an Excel (.xlsx) file.');
    return readStockSheet(req.body);
  };
  const importHandlers = {
    importTemplate: asyncHandler(async (_req, res) => {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="stock-import-template.xlsx"');
      res.send(await stockTemplate());
    }),
    importPreview: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await stockImport.preview(await sheetOf(req)));
    }),
    importStock: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await stockImport.commit(actorOf(req), await sheetOf(req)), 'Imported.');
    }),
  };
  const salesRepo = new MongoSalesRepository();
  const purchaseRepo = new MongoPurchaseRepository();
  const transfers = new TransferService({ repo: new MongoTransferRepository(), products, engine, users, audit: deps.audit, now });
  const insights = new InsightsService({ products, repo: productRepo, masters, engine, now });
  const report = new ReportService({ products, engine, masters, purchase: purchaseRepo, sales: salesRepo, now, damaged: (from, to) => damages.byVariant(from, to) });
  const cutRepo = new MongoCutPieceRepository();
  const sales = new SalesService({
    cutPieces: cutRepo,
    repo: salesRepo,
    masters,
    products,
    engine,
    users,
    audit: deps.audit,
    now,
    onStockMoved: deps.onStockMoved,
    projects: deps.projects,
    allowStandalone: () => deps.settings.get('inventory.allowStandaloneSales'),
  });
  const purchase = new PurchaseService({
    direct: {
      describe: (soId) => sales.directTarget(soId),
      check: (soId, lines, reason) => sales.checkDirect(soId, lines, reason),
      locationId: () => sales.directLocationId(),
      deliver: (actor, soId, lines, note, from, reason) => sales.deliverDirect(actor, soId, lines, note, from, reason),
    },
    allowStandalone: () => deps.settings.get('inventory.allowStandalonePurchase'),
    onStockArrived: (ids) => sales.allocate(ids),
    repo: purchaseRepo,
    projects: deps.projects,
    masters,
    products,
    engine,
    users,
    audit: deps.audit,
    now,
  });
  const returnRepo = new MongoReturnRepository();
  const cutPieces = new CutPieceService({
    repo: cutRepo,
    salesRepo,
    returnRepo,
    masters,
    products,
    engine,
    users,
    audit: deps.audit,
    now,
    projects: deps.projects,
    onStockMoved: (ids) => sales.allocate(ids),
  });
  const returns = new ReturnService({
    cutPieces: cutRepo,
    repo: returnRepo,
    salesRepo,
    purchaseRepo,
    sales,
    purchase,
    masters,
    products,
    engine,
    users,
    audit: deps.audit,
    now,
    projects: deps.projects,
  });
  const damages = new DamageService({
    repo: damageRepo,
    returnRepo,
    cutRepo,
    products,
    engine,
    masters,
    storage: deps.storage,
    users,
    audit: deps.audit,
    now,
    onStockMoved: (ids) => sales.allocate(ids),
  });
  const damageHandlers = {
    listDamages: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListDamagesQueryDto & { page: number; pageSize: number };
      sendSuccess(req, res, await damages.list(q, actorOf(req).role === 'ADMIN'));
    }),
    createDamage: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await damages.create(actorOf(req), req.body), 'Marked damaged.', 201);
    }),
    undoDamage: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await damages.undo(actorOf(req), String(req.params['damageId'])), 'Put back into stock.');
    }),
  };
  const legacy = new LegacyStocks(products, productRepo, masters, engine, users, deps.audit, now);

  const list: RequestHandler = asyncHandler(async (req, res) => {
    const q = req.query as unknown as ListMastersQueryDto;
    const { items, total } = await listMasters.execute(q);
    sendSuccess(req, res, { items, ...pageOf(q, total) });
  });
  const create: RequestHandler = asyncHandler(async (req, res) => {
    const m = await createMaster.execute(actorOf(req), req.body);
    sendSuccess(req, res, (await toMasterDtos(masters, [m]))[0], 'Added.', 201);
  });
  const update: RequestHandler = asyncHandler(async (req, res) => {
    const m = await updateMaster.execute(actorOf(req), String(req.params['masterId']), req.body);
    sendSuccess(req, res, (await toMasterDtos(masters, [m]))[0], 'Saved.');
  });

  const id = (req: Request) => String(req.params['productId']);
  const productHandlers = {
    listProducts: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListProductsQueryDto;
      const { items, total } = await products.list(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    createProduct: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.create(actorOf(req), req.body), 'Product added.', 201);
    }),
    unmarkCuttable: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.unmarkCuttable(actorOf(req), req.body), 'Saved.');
    }),
    markCuttable: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.markCuttable(actorOf(req), req.body), 'Saved.');
    }),
    uploadTicket: asyncHandler(async (req, res) => {
      sendSuccess(req, res, products.uploadTicket());
    }),
    discardUpload: asyncHandler(async (req, res) => {
      const publicId = typeof req.query['publicId'] === 'string' ? req.query['publicId'] : '';
      await products.discardUpload(publicId);
      res.status(204).end();
    }),
    getProduct: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.get(id(req)));
    }),
    updateProduct: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.update(actorOf(req), id(req), req.body), 'Saved.');
    }),
    moves: asyncHandler(async (req, res) => {
      const q = req.query as unknown as { page: number; pageSize: number };
      const { items, total } = await products.moves(id(req), q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    stockAt: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.stockAt(id(req)));
    }),
    count: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.count(actorOf(req), req.body), 'Count recorded.', 201);
    }),
    vendorOverview: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.vendorOverview(req.params['vendorId'] as string));
    }),
    options: asyncHandler(async (req, res) => {
      sendSuccess(req, res, {
        allowStandalonePurchase: await deps.settings.get('inventory.allowStandalonePurchase'),
        allowStandaloneSales: await deps.settings.get('inventory.allowStandaloneSales'),
        colors: await products.colors(),
      });
    }),
    catalog: asyncHandler(async (req, res) => {
      const q = req.query as unknown as { search?: string; limit: number; locationId?: string };
      const found = await products.catalog(q.search, q.limit, q.locationId);
      // Warehouse-only people pick products to move; prices are not theirs to see.
      const stocks = can(actorOf(req).role as Parameters<typeof can>[0], 'stocks');
      sendSuccess(req, res, stocks ? found : found.map((v) => ({ ...v, salePrice: null, costPrice: null })));
    }),
  };

  const poId = (req: Request) => String(req.params['poId']);
  const receiptId = (req: Request) => String(req.params['receiptId']);
  const purchaseHandlers = {
    listPo: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListPoQueryDto;
      const { items, total } = await purchase.list(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    createPo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.create(actorOf(req), req.body), 'Quotation saved.', 201);
    }),
    getPo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.get(poId(req)));
    }),
    updatePo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.update(actorOf(req), poId(req), req.body), 'Saved.');
    }),
    confirmPo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.confirm(actorOf(req), poId(req)), 'Order confirmed.');
    }),
    cancelPo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.cancel(actorOf(req), poId(req)), 'Order cancelled.');
    }),
    listReceipts: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListReceiptsQueryDto;
      const { items, total } = await purchase.listReceipts(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    receiptFilters: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.receiptFilters());
    }),
    getReceipt: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.getReceipt(receiptId(req)));
    }),
    validateReceipt: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.validateReceipt(actorOf(req), receiptId(req), req.body), 'Stock received.');
    }),
    cancelReceipt: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await purchase.cancelReceipt(actorOf(req), receiptId(req)), 'Receipt cancelled.');
    }),
  };

  const exporter = new ExportService({ purchase, sales, report, renderPdf: renderTablePdf });
  const sendFile = (res: Parameters<RequestHandler>[1], f: { filename: string; contentType: string; body: Buffer | string }) => {
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(f.body);
  };
  const formatOf = (req: Parameters<RequestHandler>[0]): ExportFormat => (req.query['format'] === 'csv' ? 'csv' : 'pdf');
  const downloadHandlers = {
    downloadPo: asyncHandler(async (req, res) => sendFile(res, await exporter.purchaseOrder(req.params['poId'] as string, formatOf(req)))),
    downloadSo: asyncHandler(async (req, res) => sendFile(res, await exporter.salesOrder(req.params['soId'] as string, formatOf(req)))),
    downloadReport: asyncHandler(async (req, res) => {
      const q = req.query as { from?: string; to?: string; search?: string; includeDrafts?: string; categoryId?: string; sort?: StockReportSort; movement?: StockReportMovement };
      sendFile(res, await exporter.stockReport({ from: q.from, to: q.to, search: q.search, categoryId: q.categoryId, sort: q.sort, movement: q.movement, includeDrafts: q.includeDrafts === 'true' }, formatOf(req)));
    }),
    downloadRegister: asyncHandler(async (req, res) => {
      const { month } = req.query as { month: string };
      sendFile(res, {
        filename: `stock-register-${month}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        body: await registerSheet((await report.register(month)).rows),
      });
    }),
    downloadVendor: asyncHandler(async (req, res) => {
      const id = req.params['vendorId'] as string;
      sendFile(res, await exporter.vendorStatement(id, (await masters.find(id))?.name ?? '', formatOf(req)));
    }),
  };

  const stockHandlers = {
    rackBoard: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await insights.rackBoard());
    }),
    analytics: asyncHandler(async (req, res) => {
      const q = req.query as unknown as StockAnalyticsQueryDto & { days: number };
      const money = !hidesMoney(actorOf(req).role as Parameters<typeof hidesMoney>[0]);
      sendSuccess(req, res, await insights.analytics({ ...q, days: q.days, money }));
    }),
    report: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await report.run(req.query as never));
    }),
    listTransfers: asyncHandler(async (req, res) => {
      const q = req.query as unknown as { page: number; pageSize: number };
      const { items, total } = await transfers.list(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    createTransfer: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await transfers.create(actorOf(req), req.body), 'Stock moved.', 201);
    }),
  };

  const soId = (req: Request) => String(req.params['soId']);
  const deliveryId = (req: Request) => String(req.params['deliveryId']);
  const salesHandlers = {
    listSo: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListSoQueryDto;
      const { items, total } = await sales.list(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    createSo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.create(actorOf(req), req.body), 'Quotation saved.', 201);
    }),
    getSo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.get(soId(req)));
    }),
    updateSo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.update(actorOf(req), soId(req), req.body), 'Saved.');
    }),
    confirmSo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.confirm(actorOf(req), soId(req)), 'Order confirmed.');
    }),
    cancelSo: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.cancel(actorOf(req), soId(req)), 'Order cancelled.');
    }),
    projectStatus: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.projectStatus(actorOf(req), String(req.params['projectId'])));
    }),
    listDeliveries: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListDeliveriesQueryDto;
      const { items, total } = await sales.listDeliveries(q, waitsForPayment(req));
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    deliveryFilters: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await sales.deliveryFilters(waitsForPayment(req)));
    }),
    getDelivery: asyncHandler(async (req, res) => {
      if (waitsForPayment(req)) await sales.assertCleared(deliveryId(req));
      sendSuccess(req, res, await sales.getDelivery(deliveryId(req)));
    }),
    offcutPreview: asyncHandler(async (req, res) => {
      if (waitsForPayment(req)) await sales.assertCleared(deliveryId(req));
      sendSuccess(req, res, await sales.offcutPreview(deliveryId(req), req.body));
    }),
    validateDelivery: asyncHandler(async (req, res) => {
      if (waitsForPayment(req)) await sales.assertCleared(deliveryId(req));
      sendSuccess(req, res, await sales.validateDelivery(actorOf(req), deliveryId(req), req.body), 'Delivery done.');
    }),
    cancelDelivery: asyncHandler(async (req, res) => {
      if (waitsForPayment(req)) await sales.assertCleared(deliveryId(req));
      sendSuccess(req, res, await sales.cancelDelivery(actorOf(req), deliveryId(req)), 'Delivery cancelled.');
    }),
  };

  /** Taking goods back is receiving work; sending them back is delivery work. */
  const mayChange = (req: Request, kind: ReturnKind) => {
    const role = actorOf(req).role as Parameters<typeof can>[0];
    const section = kind === 'CUSTOMER' ? 'receipts' : 'deliveries';
    if (!can(role, section, 'EDIT') && !can(role, 'stocks', 'EDIT')) throw AppError.forbidden();
  };
  const returnHandlers = {
    listReturns: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListReturnsQueryDto;
      const { items, total } = await returns.list(q, waitsForPayment(req));
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    returnFilters: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await returns.filters(req.query['kind'] as ReturnKind, waitsForPayment(req)));
    }),
    returnOrders: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ReturnOrdersQueryDto;
      sendSuccess(req, res, await returns.orders(q.kind, q.search, waitsForPayment(req)));
    }),
    returnable: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ReturnableQueryDto;
      sendSuccess(req, res, await returns.returnable(q.kind, q.orderId, waitsForPayment(req)));
    }),
    createReturn: asyncHandler(async (req, res) => {
      mayChange(req, req.body.kind);
      sendSuccess(req, res, await returns.create(actorOf(req), req.body, waitsForPayment(req)), 'Return saved.', 201);
    }),
    cancelReturn: asyncHandler(async (req, res) => {
      const id = String(req.params['returnId']);
      mayChange(req, await returns.kindOf(id));
      sendSuccess(req, res, await returns.cancel(actorOf(req), id, waitsForPayment(req)), 'Return cancelled.');
    }),
  };

  const pieceId = (req: Request) => String(req.params['pieceId']);
  const cutHandlers = {
    listCutPieces: asyncHandler(async (req, res) => {
      const q = req.query as unknown as ListCutPiecesQueryDto;
      const { items, total } = await cutPieces.list(q);
      sendSuccess(req, res, { items, ...pageOf(q, total) });
    }),
    cuttableSizes: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await products.cuttableSizes());
    }),
    createCutPieces: asyncHandler(async (req, res) => {
      const role = actorOf(req).role as Parameters<typeof can>[0];
      // Delivery staff may only save what is left from a delivery.
      if (req.body.source !== 'DELIVERY' && !can(role, 'stocks', 'EDIT') && !can(role, 'warehouse', 'EDIT')) throw AppError.forbidden();
      if (req.body.source === 'DELIVERY' && waitsForPayment(req)) await sales.assertCleared(req.body.deliveryId);
      sendSuccess(req, res, await cutPieces.create(actorOf(req), req.body), 'Saved.', 201);
    }),
    recutPiece: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.recut(actorOf(req), pieceId(req), req.body), 'Saved.');
    }),
    correctCutPiece: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.correct(actorOf(req), pieceId(req), req.body), 'Saved.');
    }),
    cutPlan: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.plan(req.query as unknown as CutPlanQueryDto));
    }),
    removeCutPiece: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.remove(actorOf(req), pieceId(req), req.body), 'Removed.');
    }),
    undoCutDamage: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.undoDamage(actorOf(req), pieceId(req)), 'Put back.');
    }),
    moveCutPiece: asyncHandler(async (req, res) => {
      sendSuccess(req, res, await cutPieces.move(actorOf(req), pieceId(req), req.body), 'Moved.');
    }),
  };

  return {
    legacyStocks: legacy,
    contract: {
      listMasters: async (q) => {
        const { items, total } = await listMasters.execute(q);
        return { items, ...pageOf(q, total) };
      },
      variantStocks: async (variantIds) => {
        const info = await products.variantInfo(variantIds);
        const levels = await engine.levels(variantIds);
        const incoming = await purchaseRepo.incomingByVariant(variantIds, false);
        const dtos = await products.toDtos(await productRepo.findByVariantIds(variantIds));
        const vendorOf = new Map(dtos.map((p) => [p.id, { id: p.vendorId, name: p.vendorName }]));
        return variantIds.flatMap((variantId) => {
          const i = info.get(variantId);
          if (!i) return [];
          const lv = levels.get(variantId) ?? { onHand: 0, reserved: 0 };
          const vendor = vendorOf.get(i.productId);
          return [
            {
              barLength: i.cutLength,
              barWidth: i.cutWidth,
              variantId,
              productId: i.productId,
              code: i.code,
              label: i.label,
              unit: i.unit,
              archived: i.archived,
              onHand: lv.onHand,
              reserved: lv.reserved,
              free: lv.onHand - lv.reserved,
              incoming: incoming.get(variantId) ?? 0,
              vendorId: vendor?.id ?? null,
              vendorName: vendor?.name ?? null,
              salePrice: i.salePrice,
              costPrice: i.costPrice,
            },
          ];
        });
      },
      searchVariants: (search, limit) => products.catalog(search, limit),
      nearestSize: (variantId, length, width) => products.nearestSize(variantId, length, width ?? null),
      planCutLengths: async (lines) => {
        const info = await products.variantInfo(lines.map((l) => l.variantId));
        // What is left of a leftover after one line is what the next line may still use.
        const used = new Map<string, CutSize[]>();
        const out: { bars: number; fromPieces: number }[] = [];
        for (const l of lines) {
          const cut = { length: l.length, width: l.width ?? null };
          const found = await cutRepo.availableFor(await products.sameKind(l.variantId), Math.min(cut.length, cut.width ?? cut.length));
          const free = found
            .filter((p) => !!p.width === !!cut.width)
            .flatMap((p) => (used.get(p.id) ?? [{ length: p.length, width: p.width ?? null }]).map((x, k) => ({ ...x, id: `${p.id}/${k}` })));
          const i = info.get(l.variantId);
          const plan = planCuts(free, l.count, cut, { length: i?.cutLength ?? 0, width: i?.cutWidth ?? null });
          for (const h of plan.holds) {
            const [pieceId] = h.pieceId.split('/') as [string];
            const rest = free.filter((x) => x.id.startsWith(`${pieceId}/`)).flatMap((x) => (x.id === h.pieceId ? leftoversOf(x, cut, h.cuts) : [x]));
            used.set(pieceId, rest);
          }
          out.push({ bars: plan.bars, fromPieces: plan.fromPieces });
        }
        return out;
      },
      createSalesQuotation: (actor, body) => sales.create(actor, body, { fromBoq: true }),
      createPurchaseQuotation: (actor, body) => purchase.create(actor, body, { fromBoq: true }),
      getSalesOrder: (id) => sales.get(id),
      getPurchaseOrder: (id) => purchase.get(id),
    },
    seedDefaults: () => masters.seedDefaults(),
    buildRouter: () =>
      buildInventoryRouter({
        listMasters: list,
        createMaster: create,
        updateMaster: update,
        ...importHandlers,
        ...productHandlers,
        ...purchaseHandlers,
        ...salesHandlers,
        ...stockHandlers,
        ...damageHandlers,
        ...downloadHandlers,
        ...returnHandlers,
        ...cutHandlers,
      }),
  };
}
