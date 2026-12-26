import { Types } from 'mongoose';
import { escapeRegex } from '@/shared/db/mongoErrors.js';
import type { CutPiece, CutPieceFilter, CutPieceRepositoryPort, NewCutPiece } from '../domain/cutPiece.entity.js';
import { CutPieceModel, type CutPieceDoc } from './cutPiece.schema.js';
import { CounterModel } from './purchase.schema.js';

const toPiece = (d: CutPieceDoc & { _id: unknown }): CutPiece => ({
  id: String(d._id),
  code: d.code,
  batchId: d.batchId,
  productId: d.productId,
  variantId: d.variantId,
  length: d.length,
  originalLength: d.originalLength,
  width: d.width ?? null,
  originalWidth: d.originalWidth ?? null,
  height: d.height ?? null,
  originalHeight: d.originalHeight ?? null,
  unit: d.unit ?? 'ft',
  status: d.status,
  source: d.source,
  locationId: d.locationId,
  barLocationId: d.barLocationId,
  deliveryId: d.deliveryId,
  deliveryNumber: d.deliveryNumber,
  orderId: d.orderId,
  orderNumber: d.orderNumber,
  customerName: d.customerName,
  projectId: d.projectId,
  note: d.note,
  history: (d.history ?? []).map((h) => ({ kind: h.kind as 'CUT', text: h.text as string, byId: h.byId as string, at: h.at as Date })),
  holdLineId: d.holdLineId ?? null,
  damaged: d.damaged ?? null,
  byId: d.byId,
  at: d.at,
});

export class MongoCutPieceRepository implements CutPieceRepositoryPort {
  async createMany(pieces: NewCutPiece[]): Promise<CutPiece[]> {
    const counter = await CounterModel.findOneAndUpdate(
      { _id: 'CP' },
      { $inc: { seq: pieces.length } },
      { upsert: true, new: true },
    );
    const first = counter.seq - pieces.length + 1;
    const docs = await CutPieceModel.insertMany(
      pieces.map((p, i) => ({ ...p, code: `CP-${String(first + i).padStart(4, '0')}`, length: p.originalLength, width: p.originalWidth ?? null, height: p.originalHeight ?? null, status: 'AVAILABLE' })),
    );
    return docs.map((d) => toPiece(d.toObject()));
  }

  async find(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await CutPieceModel.findById(id).lean();
    return d ? toPiece(d) : null;
  }

  async list(f: CutPieceFilter, page: { page: number; pageSize: number }) {
    const re = f.match ? new RegExp(escapeRegex(f.match.text), 'i') : null;
    const query = {
      ...(f.status ? { status: f.status } : {}),
      ...(f.variantId ? { variantId: f.variantId } : {}),
      ...(f.match && re
        ? {
            $or: [
              { code: re },
              { orderNumber: re },
              { deliveryNumber: re },
              { customerName: re },
              { variantId: { $in: f.match.variantIds } },
            ],
          }
        : {}),
    };
    const [docs, total] = await Promise.all([
      CutPieceModel.find(query)
        .sort({ at: -1, code: -1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      CutPieceModel.countDocuments(query),
    ]);
    return { items: docs.map(toPiece), total };
  }

  async ofOrder(orderId: string) {
    return (await CutPieceModel.find({ orderId }).lean()).map(toPiece);
  }
  async hold(id: string, lineId: string) {
    if (!Types.ObjectId.isValid(id)) return false;
    const r = await CutPieceModel.updateOne({ _id: new Types.ObjectId(id), status: 'AVAILABLE' }, { $set: { status: 'RESERVED', holdLineId: lineId } });
    return r.modifiedCount === 1;
  }
  async heldBy(lineIds: string[]) {
    return (await CutPieceModel.find({ holdLineId: { $in: lineIds }, status: 'RESERVED' }).lean()).map(toPiece);
  }
  async settle(id: string, status: CutPiece['status']) {
    await CutPieceModel.updateOne({ _id: new Types.ObjectId(id), status: 'RESERVED' }, { $set: { status, holdLineId: null } });
  }

  async damagedBetween(from?: Date, to?: Date): Promise<CutPiece[]> {
    const at = from || to ? { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) } : { $type: 'date' };
    return (await CutPieceModel.find({ status: 'SCRAPPED', 'damaged.at': at }).limit(5000).lean()).map(toPiece);
  }

  async restoreDamaged(id: string, history: NonNullable<CutPiece['history']>) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await CutPieceModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), status: 'SCRAPPED', damaged: { $ne: null } },
      { $set: { status: 'AVAILABLE', damaged: null, history } },
      { new: true },
    ).lean();
    return d ? toPiece(d) : null;
  }

  async change(id: string, expected: Parameters<CutPieceRepositoryPort['change']>[1], patch: Parameters<CutPieceRepositoryPort['change']>[2]) {
    if (!Types.ObjectId.isValid(id)) return null;
    const d = await CutPieceModel.findOneAndUpdate(
      // Pieces saved before height existed have no field at all, which `null` matches.
      { _id: new Types.ObjectId(id), status: 'AVAILABLE', length: expected.length, width: expected.width ?? null, height: expected.height ?? null },
      { $set: patch },
      { new: true },
    ).lean();
    return d ? toPiece(d) : null;
  }
}
