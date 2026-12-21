import type { ProductTypeDto } from '@vastu/contracts';

export interface ProductTypeRepositoryPort {
  /** In the order they were added. */
  findAll(): Promise<ProductTypeDto[]>;
  /** Adds the ones whose key is not there yet. */
  insertMissing(types: Array<Pick<ProductTypeDto, 'key' | 'name'>>): Promise<void>;
  update(key: string, patch: { name?: string; archived?: boolean }): Promise<boolean>;
}
