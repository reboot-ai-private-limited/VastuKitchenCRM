/**
 * Moves existing products to units that decide cutting, size fields and box packs. `preview` proposes
 * one row per kind for someone to correct; `apply` takes the corrected rows. A blank cell means
 * "leave as it is", and applying the same rows twice changes nothing the second time.
 */
import { CUT_TYPE_LABEL, sheetSizeFromName, type CutRule, type CutType, type UpdateProductBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Master, MasterRepositoryPort } from '../../domain/master.entity.js';
import type { Product, ProductRepositoryPort, StockEnginePort, Variant } from '../../domain/product.entity.js';
import type { PurchaseRepositoryPort } from '../../domain/purchase.entity.js';
import type { SalesRepositoryPort } from '../../domain/sales.entity.js';
import { fold } from '../../domain/stockImport.js';
import type { Actor, CreateMasterUseCase, UpdateMasterUseCase } from './masters.usecases.js';
import { ruleOf, type ProductService } from './products.usecases.js';

export interface MigrationRow {
  productId: string;
  variantId: string;
  item: string;
  code: string;
  unitNow: string;
  /** Unit name or short form. */
  unit: string;
  /** Blank: as the unit says (or whatever the product is set to now). */
  cutting: string;
  length: number | null;
  width: number | null;
  thickness: number | null;
  packUnit: string;
  packSize: number | null;
}

export interface MigrationResult {
  changed: string[];
  converted: string[];
  skipped: { item: string; reason: string }[];
}

export interface MigrationDeps {
  products: Pick<ProductService, 'update' | 'followUnit'>;
  repo: ProductRepositoryPort;
  masters: MasterRepositoryPort;
  createMaster: Pick<CreateMasterUseCase, 'execute'>;
  updateMaster: Pick<UpdateMasterUseCase, 'execute'>;
  engine: StockEnginePort;
  sales: Pick<SalesRepositoryPort, 'outgoingByVariant'>;
  purchases: Pick<PurchaseRepositoryPort, 'incomingByVariant'>;
  now: () => Date;
}

/** Units that get a cutting value when they have none. */
const UNIT_CUTS: Record<string, CutType> = { sheet: 'SHEET', bar: 'LENGTH', profile: 'LENGTH' };
const BOARD = /BOARD|PLY|MDF|HDF|LAMINATE|\bLAM\b|DOOR|ACRYLIC|VENEER/i;
const THICKNESS = /(\d+(?:\.\d+)?)\s*MM\b/i;

export class UnitMigrationService {
  constructor(private readonly d: MigrationDeps) {}

  private async all(): Promise<Product[]> {
    const out: Product[] = [];
    for (let page = 1; ; page++) {
      const { items, total } = await this.d.repo.list({ includeArchived: false }, { page, pageSize: 500 });
      out.push(...items);
      if (page * 500 >= total) return out;
    }
  }

  private async units(): Promise<Master[]> {
    return (await this.d.masters.list({ kind: 'unit', includeArchived: false }, { page: 1, pageSize: 500 })).items;
  }

  async preview(): Promise<MigrationRow[]> {
    const units = await this.units();
    const rows: MigrationRow[] = [];
    for (const p of await this.all()) {
      const unit = units.find((u) => u.id === p.unitId);
      for (const v of p.variants.filter((x) => !x.archived)) {
        const first = v.packs?.find((x) => x.unitId === p.priceUnitId) ?? v.packs?.[0];
        const pack = units.find((u) => u.id === first?.unitId);
        const words = `${v.size ?? ''} ${v.dimension ?? ''}`;
        const board = BOARD.test(p.name) && !p.name.toUpperCase().startsWith('HW_');
        const size = sheetSizeFromName(words) ?? sheetSizeFromName(p.name);
        const isSheet = fold(unit?.name ?? '') === 'sheet' || (board && !!size);
        const thickness = isSheet || board ? (THICKNESS.exec(words) ?? THICKNESS.exec(p.name))?.[1] : undefined;
        rows.push({
          productId: p.id,
          variantId: v.id,
          item: p.name,
          code: v.code,
          unitNow: unit?.name ?? '',
          unit: isSheet ? 'Sheet' : (unit?.name ?? ''),
          cutting: ruleOf(p) === 'UNIT' ? '' : CUT_TYPE_LABEL[ruleOf(p) as CutType | 'NONE'],
          length: v.length ?? (isSheet ? (size?.length ?? null) : null),
          width: v.width ?? (isSheet ? (size?.width ?? null) : null),
          thickness: v.thickness ?? (thickness ? Number(thickness) : null),
          packUnit: pack?.name ?? '',
          packSize: first?.size ?? null,
        });
      }
    }
    return rows;
  }

  async apply(actor: Actor, rows: MigrationRow[]): Promise<MigrationResult> {
    const result: MigrationResult = { changed: [], converted: [], skipped: [] };
    // The standard units and their families.
    await this.d.masters.seedDefaults();
    const units = await this.units();
    const unitNamed = async (name: string): Promise<Master> => {
      const found = units.find((u) => fold(u.name) === fold(name) || fold(u.shortName ?? '') === fold(name));
      if (found) return found;
      const made = await this.d.createMaster.execute(actor, { kind: 'unit', name, shortName: name.slice(0, 10).toLowerCase(), cutType: UNIT_CUTS[fold(name)] ?? null });
      units.push(made);
      return made;
    };
    // Units from before cutting was a unit's business.
    for (const u of [...units]) {
      const cut = UNIT_CUTS[fold(u.name)];
      if (cut && !u.cutType) {
        const saved = await this.d.updateMaster.execute(actor, u.id, { cutType: cut });
        units[units.indexOf(u)] = saved;
        for (const item of saved.leftAlone ?? []) result.skipped.push({ item, reason: `Still being cut, so it does not follow ${u.name} yet.` });
      }
    }

    const byProduct = new Map<string, MigrationRow[]>();
    for (const r of rows) byProduct.set(r.productId, [...(byProduct.get(r.productId) ?? []), r]);
    for (const [productId, mine] of byProduct) {
      const item = mine[0]!.item;
      try {
        const p = await this.d.repo.find(productId);
        if (!p) throw AppError.notFound('Product not found.');
        const one = (key: 'unit' | 'cutting' | 'packUnit') => {
          const values = [...new Set(mine.map((r) => r[key].trim()).filter(Boolean))];
          if (values.length > 1) throw AppError.badRequest(`Its rows disagree on ${key}: ${values.join(', ')}.`);
          return values[0];
        };
        const unitName = one('unit');
        const packName = one('packUnit') ?? (mine.some((r) => r.packSize) && !p.variants.some((v) => v.packs?.length) ? 'Box' : undefined);
        const unitId = unitName ? (await unitNamed(unitName)).id : p.unitId;
        const packId = packName ? (await unitNamed(packName)).id : null;
        // The first pack a product gets is what its prices are for.
        const priceUnitId = packId && !p.variants.some((v) => v.packs?.length) ? packId : (p.priceUnitId ?? null);
        const rule = readRule(one('cutting'));

        // Counted in boxes until now, in pieces from here: the numbers are multiplied by the box size.
        const unboxing = !!p.unitId && p.unitId !== unitId && p.unitId === packId;
        const sizeNow = (v: Variant) => v.packs?.find((x) => x.unitId === packId)?.size ?? null;
        const sizeOf = (id: string) => mine.find((r) => r.variantId === id)?.packSize ?? p.variants.filter((v) => v.id === id).map(sizeNow)[0] ?? null;
        if (unboxing) await this.assertIdle(p, sizeOf);

        const changed = (v: Variant) => {
          const r = mine.find((x) => x.variantId === v.id);
          if (!r) return false;
          if (packId && r.packSize !== null && r.packSize !== sizeNow(v)) return true;
          return (['length', 'width', 'thickness'] as const).some((k) => r[k] !== null && r[k] !== (v[k] ?? null));
        };
        const differs = unitId !== p.unitId || priceUnitId !== (p.priceUnitId ?? null) || (!!rule && rule !== ruleOf(p)) || p.variants.some(changed);
        if (!differs) continue;

        // Stock first: a run that stops half way counts each rack only once when repeated.
        if (unboxing) await this.toPieces(actor, p, sizeOf);
        const body: UpdateProductBodyDto = {
          ...(unitId && unitId !== p.unitId ? { unitId } : {}),
          priceUnitId,
          ...(rule ? { cutRule: rule } : {}),
          ...(unboxing ? { minLevel: p.minLevel * (sizeOf(p.variants[0]!.id) ?? 1) } : {}),
          variants: p.variants.map((v) => {
            const r = mine.find((x) => x.variantId === v.id);
            return {
              id: v.id,
              code: v.code,
              brandId: v.brandId,
              size: v.size,
              color: v.color,
              dimension: v.dimension,
              salePrice: v.salePrice,
              costPrice: v.costPrice,
              archived: v.archived,
              ...(r?.length != null ? { length: r.length } : {}),
              ...(r?.width != null ? { width: r.width } : {}),
              ...(r?.thickness != null ? { thickness: r.thickness } : {}),
              ...(r?.length != null || r?.width != null ? { sizeUnit: 'ft' as const } : {}),
              ...(packId && r?.packSize != null ? { packs: [...(v.packs ?? []).filter((x) => x.unitId !== packId), { unitId: packId, size: r.packSize }] } : {}),
            };
          }),
        };
        await this.d.products.update(actor, p.id, body);
        result.changed.push(item);
        if (unboxing) result.converted.push(item);
      } catch (err) {
        result.skipped.push({ item, reason: err instanceof AppError ? err.message : 'Could not change this item.' });
        if (!(err instanceof AppError)) console.error(item, err);
      }
    }
    return result;
  }

  private async assertIdle(p: Product, sizeOf: (id: string) => number | null): Promise<void> {
    const ids = p.variants.map((v) => v.id);
    if (p.variants.some((v) => !v.archived && !sizeOf(v.id))) throw AppError.badRequest('Give every kind a pack size to change boxes into pieces.');
    const [out, coming, levels] = await Promise.all([
      this.d.sales.outgoingByVariant(ids, true),
      this.d.purchases.incomingByVariant(ids, true),
      this.d.engine.levels(ids),
    ]);
    if (ids.some((id) => (out.get(id) ?? 0) > 0 || (coming.get(id) ?? 0) > 0 || (levels.get(id)?.reserved ?? 0) > 0)) {
      throw AppError.conflict('It is on an open order or quotation. Finish or cancel that first.');
    }
  }

  private async toPieces(actor: Actor, p: Product, sizeOf: (id: string) => number | null): Promise<void> {
    for (const q of await this.d.engine.quants(p.variants.map((v) => v.id))) {
      const size = sizeOf(q.variantId);
      if (!size || q.qty <= 0) continue;
      const out = await this.d.engine.count({
        productId: p.id,
        variantId: q.variantId,
        locationId: q.locationId,
        counted: q.qty * size,
        note: `Boxes changed to pieces (×${size})`,
        byId: actor.id,
        at: this.d.now(),
        requestId: `boxes-to-pieces:${q.variantId}:${q.locationId}`,
      });
      if (!out.ok) throw AppError.conflict('The stock could not be recounted.');
    }
  }
}

function readRule(text: string | undefined): CutRule | null {
  if (!text) return null;
  const t = fold(text);
  if (t.startsWith('not') || t === 'no' || t === 'none') return 'NONE';
  if (t.includes('length')) return 'LENGTH';
  if (t.startsWith('sheet')) return 'SHEET';
  if (t.includes('unit')) return 'UNIT';
  throw AppError.badRequest(`CUTTING "${text}" is not one of Not cut, By length, Sheet.`);
}
