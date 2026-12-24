import type { DamageReason } from '@vastu/contracts';
import type { ImageRef } from './product.entity.js';

export interface Damage {
  id: string;
  productId: string;
  variantId: string;
  locationId: string;
  quantity: number;
  reason: DamageReason;
  note: string | null;
  photo: ImageRef | null;
  /** Cost price of one unit when it was written off. */
  unitCost: number | null;
  requestId: string | null;
  byId: string;
  at: Date;
  undoneAt: Date | null;
  undoneById: string | null;
}

export type NewDamage = Omit<Damage, 'id' | 'undoneAt' | 'undoneById'>;

export interface DamageFilter {
  from?: Date | undefined;
  to?: Date | undefined;
  productId?: string | undefined;
  variantIds?: string[] | undefined;
}

export interface DamageRepositoryPort {
  create(input: NewDamage): Promise<Damage>;
  find(id: string): Promise<Damage | null>;
  findByRequest(requestId: string): Promise<Damage | null>;
  /** Entries that still stand, newest first. */
  standing(f: DamageFilter): Promise<Damage[]>;
  /** Atomic standing → undone; null when it was already undone. */
  claimUndo(id: string, byId: string, at: Date): Promise<Damage | null>;
  releaseUndo(id: string): Promise<void>;
  photoInUse(publicId: string): Promise<boolean>;
}
