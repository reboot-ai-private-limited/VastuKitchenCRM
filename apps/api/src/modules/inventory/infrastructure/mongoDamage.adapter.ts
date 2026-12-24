import { Types } from 'mongoose';
import type { Damage, DamageFilter, DamageRepositoryPort, NewDamage } from '../domain/damage.entity.js';
import { DamageModel, type DamageDoc } from './damage.schema.js';

const toDamage = (d: DamageDoc & { _id: unknown }): Damage => ({
  id: String(d._id),
  productId: d.productId,
  variantId: d.variantId,
  locationId: d.locationId,
  quantity: d.quantity,
  reason: d.reason,
  note: d.note,
  photo: d.photo,
  unitCost: d.unitCost,
  requestId: d.requestId ?? null,
  byId: d.byId,
  at: d.at,
  undoneAt: d.undoneAt,
  undoneById: d.undoneById,
});

export class MongoDamageRepository implements DamageRepositoryPort {
  async create(input: NewDamage): Promise<Damage> {
    const { requestId, ...rest } = input;
    // Left out, not null: the unique index must skip entries without one.
    return toDamage(await DamageModel.create({ ...rest, ...(requestId ? { requestId } : {}) }));
  }
  async find(id: string): Promise<Damage | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await DamageModel.findById(id).lean();
    return d ? toDamage(d) : null;
  }
  async findByRequest(requestId: string): Promise<Damage | null> {
    const d = await DamageModel.findOne({ requestId }).lean();
    return d ? toDamage(d) : null;
  }
  async standing(f: DamageFilter): Promise<Damage[]> {
    const filter: Record<string, unknown> = { undoneAt: null };
    if (f.productId) filter['productId'] = f.productId;
    if (f.variantIds) filter['variantId'] = { $in: f.variantIds };
    if (f.from || f.to) filter['at'] = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lt: f.to } : {}) };
    return (await DamageModel.find(filter).sort({ at: -1 }).limit(5000).lean()).map(toDamage);
  }
  async claimUndo(id: string, byId: string, at: Date): Promise<Damage | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await DamageModel.findOneAndUpdate({ _id: id, undoneAt: null }, { $set: { undoneAt: at, undoneById: byId } }, { new: true }).lean();
    return d ? toDamage(d) : null;
  }
  async releaseUndo(id: string): Promise<void> {
    await DamageModel.updateOne({ _id: id }, { $set: { undoneAt: null, undoneById: null } });
  }
  async photoInUse(publicId: string): Promise<boolean> {
    return Boolean(await DamageModel.exists({ 'photo.publicId': publicId }));
  }
}
