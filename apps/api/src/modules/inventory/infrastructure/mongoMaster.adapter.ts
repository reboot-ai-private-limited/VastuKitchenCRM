import { Types } from 'mongoose';
import { CATCH_ALL_UNIT, DEFAULT_GST_PERCENTS, DEFAULT_UNITS, type MasterKind } from '@vastu/contracts';
import { isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type {
  Master,
  MasterPatch,
  MasterRepositoryPort,
  MasterWrite,
  NewMaster,
} from '../domain/master.entity.js';
import { MasterModel, type MasterDoc } from './master.schema.js';

const keyOf = (name: string, warehouseId: string | null) =>
  `${warehouseId ?? ''}|${name.trim().toLowerCase()}`;

const toMaster = (d: MasterDoc & { _id: unknown }): Master => ({
  id: String(d._id),
  kind: d.kind,
  name: d.name,
  shortName: d.shortName,
  address: d.address,
  percent: d.percent,
  gstin: d.gstin,
  phone: d.phone,
  warehouseId: d.warehouseId,
  parentId: d.parentId ?? null,
  cutType: d.cutType ?? null,
  family: d.family ?? null,
  factor: d.factor ?? null,
  locationType: d.locationType,
  archived: d.archived,
  updatedAt: d.updatedAt,
});

export class MongoMasterRepository implements MasterRepositoryPort {
  async create(input: NewMaster): Promise<MasterWrite> {
    try {
      const doc = await MasterModel.create({
        ...input,
        // A GST slab is unique by its percent; everything else by name (a rack, by name within its warehouse).
        key: input.kind === 'gst' ? String(input.percent) : keyOf(input.name, input.parentId ?? input.warehouseId),
      });
      return { ok: true, master: toMaster(doc) };
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, reason: 'DUPLICATE' };
      throw err;
    }
  }

  async update(id: string, patch: MasterPatch): Promise<MasterWrite> {
    if (!Types.ObjectId.isValid(id)) return { ok: false, reason: 'NOT_FOUND' };
    const current = await MasterModel.findById(id);
    if (!current) return { ok: false, reason: 'NOT_FOUND' };
    const next: Partial<MasterDoc> = { ...patch };
    if (current.kind === 'gst' && patch.percent !== undefined) next.key = String(patch.percent);
    else if (current.kind !== 'gst' && patch.name !== undefined) {
      next.key = keyOf(patch.name, current.parentId ?? current.warehouseId);
    }
    try {
      const doc = await MasterModel.findByIdAndUpdate(id, { $set: next }, { new: true });
      return doc ? { ok: true, master: toMaster(doc) } : { ok: false, reason: 'NOT_FOUND' };
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, reason: 'DUPLICATE' };
      throw err;
    }
  }

  async find(id: string): Promise<Master | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await MasterModel.findById(id).lean();
    return doc ? toMaster(doc) : null;
  }

  async findByName(kind: MasterKind, name: string): Promise<Master | null> {
    const doc = await MasterModel.findOne({ kind, key: keyOf(name, null) }).lean();
    return doc ? toMaster(doc) : null;
  }

  async list(
    f: Parameters<MasterRepositoryPort['list']>[0],
    page: { page: number; pageSize: number },
  ) {
    const filter: Record<string, unknown> = { kind: f.kind };
    if (!f.includeArchived) filter['archived'] = false;
    if (f.warehouseId) filter['warehouseId'] = f.warehouseId;
    if (f.search) {
      filter['name'] = new RegExp(f.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const [docs, total] = await Promise.all([
      MasterModel.find(filter)
        .sort(f.kind === 'gst' ? { percent: 1 } : { name: 1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      MasterModel.countDocuments(filter),
    ]);
    return { items: docs.map(toMaster), total };
  }

  async seedDefaults(): Promise<void> {
    if ((await MasterModel.countDocuments({ kind: 'gst' })) === 0) {
      for (const percent of DEFAULT_GST_PERCENTS) {
        await this.create({
          kind: 'gst',
          name: percent === 0 ? 'GST 0% (exempt)' : `GST ${percent}%`,
          percent,
          shortName: null,
          address: null,
          gstin: null,
          phone: null,
          warehouseId: null,
          locationType: null,
        });
      }
    }
    if ((await MasterModel.countDocuments({ kind: 'unit' })) === 0) {
      for (const [name, shortName, cutType, family, factor] of DEFAULT_UNITS) {
        await this.create({
          kind: 'unit',
          name,
          shortName,
          cutType,
          family: family ?? null,
          factor: factor ?? null,
          percent: null,
          address: null,
          gstin: null,
          phone: null,
          warehouseId: null,
          locationType: null,
        });
      }
    }
    // Older databases: give the standard units their family, and add the ones that are missing. A unit
    // whose family was chosen by hand (even "none") has the field and is left alone.
    for (const [name, shortName, , family, factor] of DEFAULT_UNITS) {
      if (!family) continue;
      const same = { kind: 'unit', key: keyOf(name, null) };
      if ((await MasterModel.countDocuments(same)) === 0) {
        await this.create({ kind: 'unit', name, shortName, cutType: null, family, factor: factor!, percent: null, address: null, gstin: null, phone: null, warehouseId: null, locationType: null });
      } else {
        await MasterModel.updateOne({ ...same, family: { $exists: false } }, { $set: { family, factor } });
      }
    }
    // Older databases already have units: make sure the catch-all one exists (an archived one counts, so it is not re-added).
    const [name, shortName] = CATCH_ALL_UNIT;
    if ((await MasterModel.countDocuments({ kind: 'unit', name })) === 0) {
      await this.create({ kind: 'unit', name, shortName, percent: null, address: null, gstin: null, phone: null, warehouseId: null, locationType: null });
    }
  }
}
