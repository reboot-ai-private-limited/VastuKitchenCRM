import { Types } from 'mongoose';
import type { ReturnKind } from '@vastu/contracts';
import { escapeRegex, isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type { NewStockReturn, ReturnFilter, ReturnRepositoryPort, StockReturn } from '../domain/return.entity.js';
import { ReturnLockModel, StockReturnModel, type StockReturnDoc } from './return.schema.js';

const oid = (id: string) => new Types.ObjectId(id);
const valid = (id: string) => Types.ObjectId.isValid(id);

const toReturn = (d: StockReturnDoc & { _id: unknown }): StockReturn => ({
  id: String(d._id),
  number: d.number,
  kind: d.kind,
  status: d.status,
  orderId: d.orderId,
  orderNumber: d.orderNumber,
  partyId: d.partyId,
  partyName: d.partyName,
  projectId: d.projectId,
  lines: d.lines.map((l) => ({
    productId: l.productId,
    variantId: l.variantId,
    quantity: l.quantity,
    damaged: l.damaged ?? 0,
    locationId: l.locationId,
  })),
  reason: d.reason,
  replacementId: d.replacementId,
  replacementNumber: d.replacementNumber,
  requestId: d.requestId ?? null,
  byId: d.byId,
  at: d.at,
  cancelledById: d.cancelledById,
  cancelledAt: d.cancelledAt,
});

export class MongoReturnRepository implements ReturnRepositoryPort {
  async lock(key: string): Promise<boolean> {
    try {
      await ReturnLockModel.create({ _id: key, at: new Date() });
      return true;
    } catch (err) {
      if (isDuplicateKey(err)) return false;
      throw err;
    }
  }
  async unlock(key: string): Promise<void> {
    await ReturnLockModel.deleteOne({ _id: key });
  }
  async create(input: NewStockReturn): Promise<StockReturn> {
    const { requestId, ...rest } = input;
    // Left out, not null: the unique index must skip returns without one.
    return toReturn(await StockReturnModel.create({ ...rest, ...(requestId ? { requestId } : {}) }));
  }
  async find(id: string): Promise<StockReturn | null> {
    if (!valid(id)) return null;
    const d = await StockReturnModel.findById(id).lean();
    return d ? toReturn(d) : null;
  }
  async findByRequest(requestId: string): Promise<StockReturn | null> {
    const d = await StockReturnModel.findOne({ requestId }).lean();
    return d ? toReturn(d) : null;
  }
  async ofOrder(kind: ReturnKind, orderId: string): Promise<StockReturn[]> {
    return (await StockReturnModel.find({ kind, orderId, status: 'DONE' }).lean()).map(toReturn);
  }
  async setReplacement(id: string, replacement: { id: string; number: string }): Promise<void> {
    await StockReturnModel.updateOne({ _id: oid(id) }, { $set: { replacementId: replacement.id, replacementNumber: replacement.number } });
  }
  async claimCancel(id: string, byId: string, at: Date): Promise<StockReturn | null> {
    if (!valid(id)) return null;
    const d = await StockReturnModel.findOneAndUpdate(
      { _id: oid(id), status: 'DONE' },
      { $set: { status: 'CANCELLED', cancelledById: byId, cancelledAt: at } },
      { new: true },
    ).lean();
    return d ? toReturn(d) : null;
  }
  async undoCancel(id: string): Promise<void> {
    await StockReturnModel.updateOne({ _id: oid(id) }, { $set: { status: 'DONE', cancelledById: null, cancelledAt: null } });
  }
  async list(f: ReturnFilter, page: { page: number; pageSize: number }) {
    const filter: Record<string, unknown> = {};
    if (f.kind) filter['kind'] = f.kind;
    if (f.orderId) filter['orderId'] = f.orderId;
    if (f.partyId) filter['partyId'] = f.partyId;
    if (f.projectId || f.excludeProjectIds?.length) {
      filter['projectId'] = {
        ...(f.projectId ? { $eq: f.projectId } : {}),
        ...(f.excludeProjectIds?.length ? { $nin: f.excludeProjectIds } : {}),
      };
    }
    if (f.variantId) filter['lines.variantId'] = f.variantId;
    if (f.from || f.to) filter['at'] = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lt: f.to } : {}) };
    if (f.match) {
      const rx = new RegExp(escapeRegex(f.match.text), 'i');
      filter['$or'] = [
        { number: rx },
        { orderNumber: rx },
        { partyName: rx },
        { 'lines.variantId': { $in: f.match.variantIds } },
        { projectId: { $in: f.match.projectIds } },
      ];
    }
    const [docs, total] = await Promise.all([
      StockReturnModel.find(filter).sort({ at: -1 }).skip((page.page - 1) * page.pageSize).limit(page.pageSize).lean(),
      StockReturnModel.countDocuments(filter),
    ]);
    return { items: docs.map(toReturn), total };
  }
  async withDamage(from?: Date, to?: Date): Promise<StockReturn[]> {
    const filter: Record<string, unknown> = { kind: 'CUSTOMER', status: 'DONE', 'lines.damaged': { $gt: 0 } };
    if (from || to) filter['at'] = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
    return (await StockReturnModel.find(filter).sort({ at: -1 }).limit(5000).lean()).map(toReturn);
  }
  async all(kind: ReturnKind): Promise<StockReturn[]> {
    return (await StockReturnModel.find({ kind }).sort({ at: -1 }).limit(5000).lean()).map(toReturn);
  }
}
