import {
  DEFAULT_PRODUCT_TYPES,
  MAX_PRODUCT_TYPES,
  type ProductTypeDto,
  type UpdateProductTypeBodyDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { ProductTypeRepositoryPort } from '../../domain/productType.js';

export class ProductTypeService {
  constructor(private readonly repo: ProductTypeRepositoryPort) {}

  /** Every type, archived ones too. The starting list is written the first time it is asked for. */
  async list(): Promise<ProductTypeDto[]> {
    const all = await this.repo.findAll();
    if (all.length > 0) return all;
    await this.repo.insertMissing([...DEFAULT_PRODUCT_TYPES]);
    return this.repo.findAll();
  }

  /** Refuses a key that is not on the list. An archived one is fine: records already hold it. */
  async assertKnown(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const known = new Set((await this.list()).map((t) => t.key));
    const unknown = keys.filter((k) => !known.has(k));
    if (unknown.length > 0) {
      throw AppError.badRequest(`Unknown product type: ${unknown.join(', ')}. Known: ${[...known].join(', ')}.`);
    }
  }

  async create(name: string): Promise<ProductTypeDto[]> {
    const all = await this.list();
    this.assertNameFree(all, name);
    if (all.length >= MAX_PRODUCT_TYPES) throw AppError.badRequest('There are too many product types.');
    const stem =
      name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'TYPE';
    let key = stem;
    for (let n = 2; all.some((t) => t.key === key); n++) key = `${stem}_${n}`;
    await this.repo.insertMissing([{ key, name }]);
    return this.repo.findAll();
  }

  async update(key: string, patch: UpdateProductTypeBodyDto): Promise<ProductTypeDto[]> {
    const all = await this.list();
    if (patch.name !== undefined) this.assertNameFree(all, patch.name, key);
    const ok = await this.repo.update(key, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
    });
    if (!ok) throw AppError.notFound('Product type not found.');
    return this.repo.findAll();
  }

  private assertNameFree(all: ProductTypeDto[], name: string, except?: string): void {
    const wanted = name.toLowerCase();
    if (all.some((t) => t.key !== except && t.name.toLowerCase() === wanted)) {
      throw AppError.conflict('There is already a product type with this name.');
    }
  }
}
