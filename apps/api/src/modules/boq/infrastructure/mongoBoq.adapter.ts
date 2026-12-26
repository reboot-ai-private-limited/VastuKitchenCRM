import { Types } from 'mongoose';
import type { BoqLineRecord, BoqOrdersRecord, ProjectBoq } from '../domain/boq.entity.js';
import type { BoqRepositoryPort } from '../domain/ports.js';
import { BoqModel } from './boq.schema.js';

export class MongoBoqRepository implements BoqRepositoryPort {
  async get(projectId: string): Promise<ProjectBoq> {
    const d = await BoqModel.findOne({ projectId: new Types.ObjectId(projectId) }).lean();
    return {
      projectId,
      lines: (d?.lines ?? []).map((l) => ({ ...l, note: l.note ?? null })),
      orders: d?.orders
        ? {
            salesOrderId: d.orders.salesOrderId ?? null,
            purchaseOrderIds: [...d.orders.purchaseOrderIds],
            createdAt: d.orders.createdAt,
          }
        : null,
      updatedById: d?.updatedById?.toString() ?? null,
      updatedAt: d?.updatedAt ?? null,
    };
  }

  async saveLines(projectId: string, lines: BoqLineRecord[], byId: string, at: Date): Promise<void> {
    await BoqModel.updateOne(
      { projectId: new Types.ObjectId(projectId) },
      { $set: { lines, updatedById: new Types.ObjectId(byId), updatedAt: at } },
      { upsert: true },
    );
  }

  async saveOrders(projectId: string, orders: BoqOrdersRecord): Promise<boolean> {
    const pid = new Types.ObjectId(projectId);
    await BoqModel.updateOne({ projectId: pid }, { $setOnInsert: { lines: [] } }, { upsert: true });
    const r = await BoqModel.updateOne({ projectId: pid, orders: null }, { $set: { orders } });
    return r.modifiedCount === 1;
  }

  async projectsWith(variantIds: string[]): Promise<string[]> {
    const docs = await BoqModel.find({ 'lines.variantId': { $in: variantIds } }, { projectId: 1 }).lean();
    return docs.map((d) => d.projectId.toString());
  }

  async plansCut(variantIds: string[]): Promise<boolean> {
    return !!(await BoqModel.exists({ orders: null, lines: { $elemMatch: { variantId: { $in: variantIds }, cutLength: { $gt: 0 } } } }));
  }

  async clearOrders(projectId: string): Promise<void> {
    await BoqModel.updateOne({ projectId: new Types.ObjectId(projectId) }, { $set: { orders: null } });
  }
}
