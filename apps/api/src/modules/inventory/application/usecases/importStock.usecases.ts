import type { MasterKind, StockImportPreviewDto, StockImportResultDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Master, MasterRepositoryPort } from '../../domain/master.entity.js';
import type { Product, ProductRepositoryPort, StockEnginePort } from '../../domain/product.entity.js';
import { codeFor, fold, planImport, type PlannedProduct, type SheetRow } from '../../domain/stockImport.js';
import type { CreateMasterUseCase, Actor } from './masters.usecases.js';
import type { ProductService } from './products.usecases.js';

/** Small enough that one request stays well inside the web proxy's time limit. */
export const IMPORT_BATCH = 40;

export interface StockImportDeps {
  products: Pick<ProductService, 'create'>;
  repo: ProductRepositoryPort;
  masters: MasterRepositoryPort;
  createMaster: Pick<CreateMasterUseCase, 'execute'>;
  engine: StockEnginePort;
  now: () => Date;
}

/** Bulk-adds products with their opening stock. A product that is already there is never touched. */
export class StockImportService {
  constructor(private readonly d: StockImportDeps) {}

  async preview(rows: SheetRow[]): Promise<StockImportPreviewDto> {
    const { pending, existing, issues } = await this.prepare(rows);
    const masters = await this.loadMasters();
    const missing = (kind: MasterKind, names: (string | null)[]) => {
      const out = new Map<string, string>();
      for (const n of names) if (n && !masters.find(kind, n)) out.set(fold(n), n);
      return [...out.values()].sort();
    };
    const variants = pending.flatMap((p) => p.variants);
    return {
      rows: rows.length,
      items: pending.map((p) => ({
        name: p.name,
        category: p.category,
        unit: p.unit,
        variants: p.variants.length,
        quantity: quantityOf(p),
      })),
      variants: variants.length,
      quantity: pending.reduce((n, p) => n + quantityOf(p), 0),
      existing,
      newBrands: missing('brand', variants.map((v) => v.brand)),
      newCategories: missing('category', pending.map((p) => p.category)),
      newUnits: missing('unit', [...pending.map((p) => p.unit), ...(variants.some((v) => v.packSize) ? ['Box'] : [])]),
      newRacks: missing('location', variants.flatMap((v) => [...v.stock].filter(([, s]) => s.quantity > 0).map(([rack]) => rack))),
      issues,
    };
  }

  async commit(actor: Actor, rows: SheetRow[], batch = IMPORT_BATCH): Promise<StockImportResultDto> {
    const { pending, used } = await this.prepare(rows);
    const masters = await this.loadMasters();
    const result: StockImportResultDto = { created: 0, remaining: 0, failed: [] };

    const ensure = async (kind: 'brand' | 'category' | 'unit' | 'location', name: string): Promise<string> => {
      const found = masters.find(kind, name);
      if (found) return found.id;
      const body =
        kind === 'location'
          ? { kind, name, parentId: masters.warehouse.id, locationType: 'INTERNAL' as const }
          : kind === 'unit'
            ? { kind, name, shortName: name.slice(0, 10) }
            : { kind, name };
      const made = await this.d.createMaster.execute(actor, body as never);
      masters.add(made);
      return made.id;
    };

    let taken = 0;
    for (const p of pending) {
      if (taken >= batch) break;
      taken++;
      try {
        const unitId = await ensure('unit', p.unit);
        const categoryId = await ensure('category', p.category);
        const packUnitId = p.variants.some((v) => v.packSize) ? await ensure('unit', 'Box') : null;
        const variants = [];
        for (const v of p.variants) {
          variants.push({
            code: codeFor(v.article, p.name, used),
            brandId: v.brand ? await ensure('brand', v.brand) : null,
            size: v.size,
            color: v.color,
            dimension: null,
            ...(v.length ? { length: v.length } : {}),
            ...(v.width ? { width: v.width } : {}),
            ...(v.thickness ? { thickness: v.thickness } : {}),
            ...(v.packSize ? { packs: [{ unitId: packUnitId!, size: v.packSize }] } : {}),
            salePrice: v.salePrice,
            costPrice: v.costPrice,
            image: null,
            openingQuantity: 0,
          });
        }
        // Racks first: nothing is left half done if one cannot be made.
        const rackIds = new Map<string, string>();
        for (const v of p.variants)
          for (const [rack, s] of v.stock) if (s.quantity > 0) rackIds.set(rack, await ensure('location', rack));

        const made = await this.d.products.create(actor, {
          name: p.name,
          categoryId,
          unitId,
          // Prices in the sheet are per box, when every kind has one.
          priceUnitId: p.variants.every((v) => v.packSize) ? packUnitId : null,
          gstId: null,
          vendorId: null,
          minLevel: p.minLevel,
          salePrice: null,
          costPrice: null,
          image: null,
          variants,
          openingLocationId: null,
        });
        // Each size sits in its own rack, so the opening stock is moved in one by one.
        for (const [i, v] of p.variants.entries()) {
          for (const [rack, s] of v.stock) {
            if (s.quantity <= 0) continue;
            await this.d.engine.applyMove({
              productId: made.id,
              variantId: made.variants[i]!.id,
              type: 'OPENING',
              qty: s.quantity,
              fromLocationId: null,
              toLocationId: rackIds.get(rack)!,
              note: ['Opening stock (imported)', ...s.notes].join('. ').slice(0, 300),
              byId: actor.id,
              at: this.d.now(),
            });
          }
        }
        result.created++;
      } catch (err) {
        result.failed.push({ name: p.name, message: err instanceof AppError ? err.message : 'Could not add this item.' });
      }
    }
    result.remaining = pending.length - taken;
    return result;
  }

  private async prepare(rows: SheetRow[]) {
    const { products, issues } = planImport(rows);
    const names = new Set<string>();
    const used = new Set<string>();
    for (let page = 1; ; page++) {
      const { items, total } = await this.d.repo.list({ includeArchived: true }, { page, pageSize: 500 });
      for (const p of items as Product[]) {
        names.add(fold(p.name));
        for (const v of p.variants) used.add(v.code);
      }
      if (page * 500 >= total) break;
    }
    return {
      pending: products.filter((p) => !names.has(fold(p.name))),
      existing: products.filter((p) => names.has(fold(p.name))).map((p) => p.name),
      issues,
      used,
    };
  }

  private async loadMasters() {
    const all = async (kind: MasterKind) =>
      (await this.d.masters.list({ kind, includeArchived: true }, { page: 1, pageSize: 5000 })).items;
    const warehouses = (await all('warehouse')).filter((w) => !w.archived);
    const warehouse = warehouses.find((w) => fold(w.name) === 'main warehouse') ?? warehouses[0];
    if (!warehouse) throw AppError.badRequest('Add a warehouse first: the racks go inside it.');
    const rows: Master[] = [
      ...(await all('brand')),
      ...(await all('category')),
      ...(await all('unit')),
      ...(await all('location')).filter((l) => l.warehouseId === warehouse.id && !l.parentId),
    ];
    return {
      warehouse,
      add: (m: Master) => rows.push(m),
      find: (kind: MasterKind, name: string) =>
        rows.find(
          (m) => m.kind === kind && (fold(m.name) === fold(name) || (kind === 'unit' && fold(m.shortName ?? '') === fold(name))),
        ),
    };
  }
}

const quantityOf = (p: PlannedProduct) =>
  p.variants.reduce((n, v) => n + [...v.stock.values()].reduce((m, s) => m + s.quantity, 0), 0);
