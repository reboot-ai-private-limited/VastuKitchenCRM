import { type LocationType, type MasterKind, type CutType, type UnitFamily } from '@vastu/contracts';

export interface Master {
  id: string;
  kind: MasterKind;
  name: string;
  shortName: string | null;
  address: string | null;
  percent: number | null;
  gstin: string | null;
  phone: string | null;
  warehouseId: string | null;
  /** A location inside another location; null when it sits directly in its warehouse. */
  parentId?: string | null;
  locationType: LocationType | null;
  /** Units only. */
  cutType?: CutType | null | undefined;
  family?: UnitFamily | null | undefined;
  factor?: number | null | undefined;
  archived: boolean;
  updatedAt: Date;
}

export type NewMaster = Omit<Master, 'id' | 'archived' | 'updatedAt'>;
export type MasterPatch = Partial<
  Pick<Master, 'name' | 'shortName' | 'address' | 'percent' | 'gstin' | 'phone' | 'locationType' | 'archived' | 'cutType' | 'family' | 'factor'>
>;

/** Why a master could not be saved. */
export type MasterWrite =
  | { ok: true; master: Master }
  | { ok: false; reason: 'DUPLICATE' | 'NOT_FOUND' };

export interface MasterRepositoryPort {
  create(input: NewMaster): Promise<MasterWrite>;
  update(id: string, patch: MasterPatch): Promise<MasterWrite>;
  find(id: string): Promise<Master | null>;
  findByName(kind: MasterKind, name: string): Promise<Master | null>;
  list(
    f: { kind: MasterKind; includeArchived: boolean; warehouseId?: string | undefined; search?: string | undefined },
    page: { page: number; pageSize: number },
  ): Promise<{ items: Master[]; total: number }>;
  /** Seeds the default GST slabs and units once, when the kind is empty. */
  seedDefaults(): Promise<void>;
}
