/**
 * Moves existing products to units and size fields. `preview` proposes
 * one row per kind for someone to correct; `apply` takes the corrected rows. A blank cell means
 * "leave as it is", and applying the same rows twice changes nothing the second time.
 */
import { sheetSizeFromName, type UpdateProductBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { Master, MasterRepositoryPort } from '../../domain/master.entity.js';
import type { Product, ProductRepositoryPort, Variant } from '../../domain/product.entity.js';
import { fold } from '../../domain/stockImport.js';
import type { Actor, CreateMasterUseCase } from './masters.usecases.js';
import type { ProductService } from './products.usecases.js';

export interface MigrationRow {
  productId: string;
  variantId: string;
  item: string;
  code: string;
  unitNow: string;
  /** Unit name or short form. */
  unit: string;
  length: number | null;
  width: number | null;
  thickness: number | null;
}

export interface MigrationResult {
  changed: string[];
  skipped: { item: string; reason: string }[];
}

export interface MigrationDeps {
  products: Pick<ProductService, 'update'>;
  repo: ProductRepositoryPort;
  masters: MasterRepositoryPort;
  createMaster: Pick<CreateMasterUseCase, 'execute'>;
}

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
          length: v.length ?? (isSheet ? (size?.length ?? null) : null),
          width: v.width ?? (isSheet ? (size?.width ?? null) : null),
          thickness: v.thickness ?? (thickness ? Number(thickness) : null),
        });
      }
    }
    return rows;
  }

  async apply(actor: Actor, rows: MigrationRow[]): Promise<MigrationResult> {
    const result: MigrationResult = { changed: [], skipped: [] };
    // The standard units and their families.
    await this.d.masters.seedDefaults();
    const units = await this.units();
    const unitNamed = async (name: string): Promise<Master> => {
      const found = units.find((u) => fold(u.name) === fold(name) || fold(u.shortName ?? '') === fold(name));
      if (found) return found;
      const made = await this.d.createMaster.execute(actor, { kind: 'unit', name, shortName: name.slice(0, 10).toLowerCase() });
      units.push(made);
      return made;
    };
    const byProduct = new Map<string, MigrationRow[]>();
    for (const r of rows) byProduct.set(r.productId, [...(byProduct.get(r.productId) ?? []), r]);
    for (const [productId, mine] of byProduct) {
      const item = mine[0]!.item;
      try {
        const p = await this.d.repo.find(productId);
        if (!p) throw AppError.notFound('Product not found.');
        const names = [...new Set(mine.map((r) => r.unit.trim()).filter(Boolean))];
        if (names.length > 1) throw AppError.badRequest(`Its rows disagree on unit: ${names.join(', ')}.`);
        const unitId = names[0] ? (await unitNamed(names[0])).id : p.unitId;

        const changed = (v: Variant) => {
          const r = mine.find((x) => x.variantId === v.id);
          if (!r) return false;
          return (['length', 'width', 'thickness'] as const).some((k) => r[k] !== null && r[k] !== (v[k] ?? null));
        };
        const differs = unitId !== p.unitId || p.variants.some(changed);
        if (!differs) continue;

        const body: UpdateProductBodyDto = {
          ...(unitId && unitId !== p.unitId ? { unitId } : {}),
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
            };
          }),
        };
        await this.d.products.update(actor, p.id, body);
        result.changed.push(item);
      } catch (err) {
        result.skipped.push({ item, reason: err instanceof AppError ? err.message : 'Could not change this item.' });
        if (!(err instanceof AppError)) console.error(item, err);
      }
    }
    return result;
  }
}
