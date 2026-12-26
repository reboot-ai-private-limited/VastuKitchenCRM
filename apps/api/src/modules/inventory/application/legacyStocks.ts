import {
  STOCK_UNITS,
  inventoryLevelOf,
  stockLevelOf,
  type CreateStockItemBodyDto,
  type ListStockItemsQueryDto,
  type PaginatedDto,
  type ProductDto,
  type StockItemDto,
  type StockMovementBodyDto,
  type StockMovementDto,
  type StockSummaryDto,
  type StockUnit,
  type UpdateStockItemBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { CatalogEntry, StocksPublicContract } from '@/modules/stocks/stocks.public.js';
import type { MasterRepositoryPort } from '../domain/master.entity.js';
import type { ProductRepositoryPort, StockEnginePort } from '../domain/product.entity.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { Actor } from './usecases/masters.usecases.js';
import type { ProductService, UserNames } from './usecases/products.usecases.js';

const pageOf = <T>(items: T[], q: { page: number; pageSize: number }, total: number): PaginatedDto<T> => ({
  items,
  page: q.page,
  pageSize: q.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
});

const isStockUnit = (u: string | null): u is StockUnit => !!u && (STOCK_UNITS as readonly string[]).includes(u);

/**
 * The old "Stocks" contract (mobile app, assistant, quotation picker), served from Inventory so
 * there is one source of truth. A legacy item is a product; its quantity is the total over its
 * variants. IN / OUT here are manual moves, kept until receipts and deliveries replace them.
 */
const perPiece = (price: number | null, packSize: number | null | undefined) => (price === null || !packSize ? price : Math.round(price / packSize));

export class LegacyStocks implements StocksPublicContract {
  constructor(
    private readonly products: ProductService,
    private readonly repo: ProductRepositoryPort,
    private readonly masters: MasterRepositoryPort,
    private readonly engine: StockEnginePort,
    private readonly users: UserNames,
    private readonly audit: AuditPublicContract,
    private readonly now: () => Date,
  ) {}

  private item(p: ProductDto): StockItemDto {
    return {
      id: p.id,
      name: p.name,
      category: p.categoryName,
      unit: isStockUnit(p.unitShort) ? p.unitShort : 'pcs',
      rate: perPiece(p.salePrice, p.variants[0]?.packSize),
      quantity: p.onHand,
      minLevel: p.minLevel,
      level: stockLevelOf(p.onHand, p.minLevel),
      archived: p.archived,
      updatedAt: p.updatedAt,
    };
  }

  /** The first active rack; on a brand-new system a "Main store / Stock" pair is made so nothing is blocked. */
  async defaultLocationId(): Promise<string> {
    const found = await this.masters.list(
      { kind: 'location', includeArchived: false },
      { page: 1, pageSize: 1 },
    );
    if (found.items[0]) return found.items[0].id;
    const wh =
      (await this.masters.findByName('warehouse', 'Main store')) ??
      (await (async () => {
        const w = await this.masters.create({
          kind: 'warehouse',
          name: 'Main store',
          shortName: 'MAIN',
          address: null,
          percent: null,
          gstin: null,
          phone: null,
          warehouseId: null,
          locationType: null,
        });
        return w.ok ? w.master : null;
      })());
    if (!wh) throw AppError.conflict('Add a warehouse and a location in Inventory → Masters first.');
    const loc = await this.masters.create({
      kind: 'location',
      name: 'Stock',
      shortName: null,
      address: null,
      percent: null,
      gstin: null,
      phone: null,
      warehouseId: wh.id,
      locationType: 'INTERNAL',
    });
    if (loc.ok) return loc.master.id;
    const again = await this.masters.list({ kind: 'location', includeArchived: false }, { page: 1, pageSize: 1 });
    if (again.items[0]) return again.items[0].id;
    throw AppError.conflict('Add a warehouse and a location in Inventory → Masters first.');
  }

  private async ensureByName(kind: 'category', name: string): Promise<string> {
    const hit = await this.masters.findByName(kind, name);
    if (hit) return hit.id;
    const made = await this.masters.create({
      kind,
      name,
      shortName: null,
      address: null,
      percent: null,
      gstin: null,
      phone: null,
      warehouseId: null,
      locationType: null,
    });
    if (made.ok) return made.master.id;
    const again = await this.masters.findByName(kind, name);
    if (again) return again.id;
    throw AppError.conflict('Could not save that category.');
  }

  private async unitId(short: StockUnit): Promise<string> {
    const units = await this.masters.list({ kind: 'unit', includeArchived: false }, { page: 1, pageSize: 100 });
    const hit = units.items.find((u) => u.shortName === short) ?? units.items[0];
    if (!hit) throw AppError.conflict('Add a unit in Inventory → Masters first.');
    return hit.id;
  }

  searchCatalog = async (search: string | undefined, limit: number): Promise<CatalogEntry[]> => {
    const rows = await this.products.catalog(search, limit);
    return rows.map((r) => ({
      id: r.variantId,
      name: r.label,
      unit: isStockUnit(r.unit) ? r.unit : 'pcs',
      rate: perPiece(r.salePrice, r.packSize),
    }));
  };

  listItems = async (q: ListStockItemsQueryDto): Promise<PaginatedDto<StockItemDto>> => {
    const category = q.category ? await this.masters.findByName('category', q.category) : null;
    if (q.category && !category) return pageOf([], q, 0);
    const { items, total } = await this.products.list({
      page: q.page,
      pageSize: q.pageSize,
      sortOrder: q.sortOrder,
      ...(q.search ? { search: q.search } : {}),
      ...(category ? { categoryId: category.id } : {}),
      lowOnly: q.lowOnly,
      includeArchived: q.includeArchived,
    });
    return pageOf(items.map((p) => this.item(p)), q, total);
  };

  getSummary = async (): Promise<StockSummaryDto> => {
    const live = await this.repo.listLive();
    const onHand = await this.engine.onHand(live.flatMap((p) => p.variants.map((v) => v.id)));
    let low = 0;
    let out = 0;
    for (const p of live) {
      const total = p.variants.reduce((n, v) => n + (onHand.get(v.id) ?? 0), 0);
      const level = inventoryLevelOf(total, p.minLevel);
      if (level === 'OUT') out += 1;
      if (level !== 'OK') low += 1;
    }
    const cats = await this.masters.list({ kind: 'category', includeArchived: false }, { page: 1, pageSize: 100 });
    return { total: live.length, low, out, categories: cats.items.map((c) => c.name).sort() };
  };

  createItem = async (actor: Actor, body: CreateStockItemBodyDto): Promise<StockItemDto> => {
    const categoryId = body.category ? await this.ensureByName('category', body.category) : null;
    const unitId = await this.unitId(body.unit);
    const locationId = body.openingQuantity > 0 ? await this.defaultLocationId() : null;
    const stem = body.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'ITEM';
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const code = `${stem}-${Math.floor(1000 + Math.random() * 9000)}`;
      try {
        const p = await this.products.create(actor, {
          name: body.name,
          categoryId,
          unitId,
          gstId: null,
          vendorId: null,
          minLevel: body.minLevel,
          salePrice: body.rate,
          costPrice: null,
          image: null,
          variants: [
            {
              code,
              brandId: null,
              size: null,
              color: null,
              dimension: null,
              salePrice: null,
              costPrice: null,
              image: null,
              openingQuantity: body.openingQuantity,
            },
          ],
          openingLocationId: locationId,
        });
        return this.item(p);
      } catch (err) {
        if (!(err instanceof AppError) || err.statusCode !== 409) throw err;
      }
    }
    throw AppError.conflict('Could not make a unique code. Please try again.');
  };

  updateItem = async (itemId: string, body: UpdateStockItemBodyDto, actor?: { id: string }): Promise<StockItemDto> => {
    const categoryId =
      body.category === undefined ? undefined : body.category ? await this.ensureByName('category', body.category) : null;
    // A boxed product is priced per box, which this screen cannot show: leave its price alone.
    const packed = body.rate !== undefined && !!(await this.products.get(itemId)).variants[0]?.packSize;
    const p = await this.products.update(
      actor ? { id: actor.id, role: 'STAFF' } : null,
      itemId,
      {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(categoryId !== undefined ? { categoryId } : {}),
        ...(body.unit !== undefined ? { unitId: await this.unitId(body.unit) } : {}),
        ...(body.rate !== undefined && !packed ? { salePrice: body.rate } : {}),
        ...(body.minLevel !== undefined ? { minLevel: body.minLevel } : {}),
        ...(body.archived !== undefined ? { archived: body.archived } : {}),
      },
    );
    return this.item(p);
  };

  recordMovement = async (
    actor: { id: string },
    itemId: string,
    body: StockMovementBodyDto,
  ): Promise<{ item: StockItemDto; movement: StockMovementDto }> => {
    const product = await this.repo.find(itemId);
    if (!product) throw AppError.notFound('Stock item not found.');
    if (product.archived) throw AppError.conflict('This item is archived.');
    const variant = product.variants.find((v) => !v.archived);
    if (!variant) throw AppError.conflict('This item has no active variant.');
    // Only what is free can be taken by hand; reserved stock belongs to a sales order.
    const raw = await this.engine.quants([variant.id]);
    const quants = raw
      .map((q) => ({ ...q, qty: q.qty - q.reserved }))
      .filter((q) => q.qty > 0)
      .sort((a, b) => b.qty - a.qty);
    const base = { productId: product.id, variantId: variant.id, note: body.note, byId: actor.id, at: this.now() };
    let balanceAfter = 0;
    let moved = body.quantity;
    let at = this.now();
    if (body.type === 'IN') {
      const to = quants[0]?.locationId ?? (await this.defaultLocationId());
      const r = await this.engine.applyMove({ ...base, type: 'MANUAL_IN', qty: body.quantity, fromLocationId: null, toLocationId: to, requestId: body.requestId });
      if (!r.ok) throw AppError.conflict('That was already recorded.');
      balanceAfter = r.move.balanceAfter;
      at = r.move.at;
    } else if (body.type === 'OUT') {
      const total = quants.reduce((n, q) => n + q.qty, 0);
      if (total < body.quantity) {
        throw AppError.conflict(`Only ${total} in stock.`, { available: total });
      }
      let left = body.quantity;
      for (const q of quants) {
        if (left <= 0) break;
        const take = Math.min(q.qty, left);
        const r = await this.engine.applyMove({ ...base, type: 'MANUAL_OUT', qty: take, fromLocationId: q.locationId, toLocationId: null, ...(left === body.quantity && body.requestId ? { requestId: body.requestId } : {}) });
        if (!r.ok) throw AppError.conflict(`Only ${r.reason === 'INSUFFICIENT' ? (r.available ?? 0) : 0} left in one location.`);
        left -= take;
        balanceAfter = r.move.balanceAfter;
        at = r.move.at;
      }
    } else {
      // ADJUST: the counted total for the item; the difference lands in the main location.
      const total = raw.reduce((n, q) => n + q.qty, 0);
      const loc = raw[0]?.locationId ?? (await this.defaultLocationId());
      const here = raw.find((q) => q.locationId === loc)?.qty ?? 0;
      const counted = body.quantity - (total - here);
      if (counted < 0) throw AppError.conflict('That total is lower than what is kept in other locations.');
      const r = await this.engine.count({ ...base, locationId: loc, counted, note: body.note ?? 'Recount', requestId: body.requestId });
      if (!r.ok) {
        throw AppError.conflict(r.reason === 'RESERVED' ? 'Some of this is promised to a sales order.' : 'That was already recorded.');
      }
      moved = body.quantity - total;
      balanceAfter = r.move?.balanceAfter ?? body.quantity;
      at = r.move?.at ?? at;
    }
    const [dto] = await this.products.toDtos([(await this.repo.find(itemId)) ?? product]);
    await this.audit.record({
      actor: { id: actor.id, role: 'STAFF' },
      action: `stock.manual_${body.type.toLowerCase()}`,
      entity: 'product',
      entityId: itemId,
      entityLabel: product.name,
      after: { type: body.type, quantity: body.quantity, note: body.note, balance: balanceAfter },
    });
    const names = await this.users.find([actor.id]);
    return {
      item: this.item(dto as ProductDto),
      movement: {
        id: `${itemId}:${at.getTime()}`,
        itemId,
        type: body.type,
        quantity: moved,
        balanceAfter,
        note: body.note,
        by: names[0] ? { id: names[0].id, name: names[0].name } : null,
        createdAt: at.toISOString(),
      },
    };
  };

  listMovements = async (
    itemId: string,
    q: { page: number; pageSize: number },
  ): Promise<PaginatedDto<StockMovementDto>> => {
    const { items, total } = await this.products.moves(itemId, q, { totalOnly: true });
    return pageOf(
      items.map((m) => ({
        id: m.id,
        itemId,
        type:
          m.type === 'COUNT'
            ? ('ADJUST' as const)
            : m.type === 'MANUAL_OUT' || m.type === 'DELIVERY' || m.type === 'VENDOR_RETURN' || ((m.type === 'CUT' || m.type === 'DAMAGE') && m.fromLocation)
              ? ('OUT' as const)
              : ('IN' as const),
        // A recount shows its signed difference, like the old ledger did.
        quantity: m.type === 'COUNT' && m.fromLocation ? -m.quantity : m.quantity,
        balanceAfter: m.balanceAfter,
        note: m.note,
        by: m.by,
        createdAt: m.at,
      })),
      q,
      total,
    );
  };
}
