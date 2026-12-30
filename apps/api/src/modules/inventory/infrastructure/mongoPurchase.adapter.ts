import { movementConditions } from './movementQuery.js';
import type { OrderRef } from '../domain/listFilter.js';
import { Types } from 'mongoose';
import type { PoStatus } from '@vastu/contracts';
import { escapeRegex } from '@/shared/db/mongoErrors.js';
import type {
  NewPo,
  NewReceipt,
  PoPatch,
  PurchaseOrder,
  PurchaseRepositoryPort,
  Receipt,
} from '../domain/purchase.entity.js';
import {
  CounterModel,
  PurchaseOrderModel,
  ReceiptModel,
  type PurchaseOrderDoc,
  type ReceiptDoc,
} from './purchase.schema.js';

const oid = (id: string) => new Types.ObjectId(id);
const valid = (id: string) => Types.ObjectId.isValid(id);

const toPo = (d: PurchaseOrderDoc & { _id: unknown }): PurchaseOrder => ({
  id: String(d._id),
  number: d.number,
  vendorId: d.vendorId,
  status: d.status,
  expectedDate: d.expectedDate,
  note: d.note,
  lines: d.lines.map((l) => ({
    id: String(l._id),
    productId: l.productId,
    variantId: l.variantId,
    ...(l.description ? { description: l.description } : {}),
    ...(l.unit ? { unit: l.unit } : {}),
    quantity: l.quantity,
    receivedQuantity: l.receivedQuantity,
    unitPrice: l.unitPrice,
    gstPercent: l.gstPercent,
  })),
  createdById: d.createdById,
  charges: (d.charges ?? []).map((c) => ({ label: c.label, amount: c.amount, gstPercent: c.gstPercent })),
  salesOrderId: d.salesOrderId ?? null,
  // Orders from before the field: only a BOQ ever linked a sales order.
  source: d.salesOrderId ? 'BOQ' : (d.source ?? 'MANUAL'),
  customer: d.customer ? { id: d.customer.id, name: d.customer.name, phone: d.customer.phone ?? null } : null,
  projectId: d.projectId ?? null,
  createdAt: d.createdAt,
  confirmedAt: d.confirmedAt,
});

const toReceipt = (d: ReceiptDoc & { _id: unknown }): Receipt => ({
  id: String(d._id),
  number: d.number,
  poId: d.poId,
  status: d.status,
  lines: d.lines.map((l) => ({
    id: String(l._id),
    productId: l.productId,
    variantId: l.variantId,
    expected: l.expected,
    received: l.received,
  })),
  locationId: d.locationId,
  doneAt: d.doneAt,
  doneById: d.doneById,
  createdAt: d.createdAt,
});

export class MongoPurchaseRepository implements PurchaseRepositoryPort {
  async incomingByVariant(variantIds: string[], includeDrafts: boolean): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (variantIds.length === 0) return out;
    const add = (rows: { _id: string; n: number }[]) => {
      for (const r of rows) out.set(r._id, (out.get(r._id) ?? 0) + r.n);
    };
    add(
      await ReceiptModel.aggregate<{ _id: string; n: number }>([
        { $match: { status: 'READY', 'lines.variantId': { $in: variantIds } } },
        { $unwind: '$lines' },
        { $match: { 'lines.variantId': { $in: variantIds } } },
        { $group: { _id: '$lines.variantId', n: { $sum: '$lines.expected' } } },
      ]),
    );
    if (includeDrafts) {
      add(
        await PurchaseOrderModel.aggregate<{ _id: string; n: number }>([
          { $match: { status: 'QUOTATION', 'lines.variantId': { $in: variantIds } } },
          { $unwind: '$lines' },
          { $match: { 'lines.variantId': { $in: variantIds } } },
          { $group: { _id: '$lines.variantId', n: { $sum: '$lines.quantity' } } },
        ]),
      );
    }
    return out;
  }

  async nextNumber(prefix: string, year: number): Promise<string> {
    const c = await CounterModel.findOneAndUpdate(
      { _id: `${prefix}/${year}` },
      { $inc: { seq: 1 } },
      { upsert: true, new: true },
    );
    return `${prefix}/${year}/${String(c.seq).padStart(4, '0')}`;
  }

  async createPo(input: NewPo): Promise<PurchaseOrder> {
    return toPo(await PurchaseOrderModel.create(input));
  }

  async findPo(id: string): Promise<PurchaseOrder | null> {
    if (!valid(id)) return null;
    const d = await PurchaseOrderModel.findById(id).lean();
    return d ? toPo(d) : null;
  }

  async updateQuotation(id: string, patch: PoPatch): Promise<PurchaseOrder | null> {
    if (!valid(id)) return null;
    const d = await PurchaseOrderModel.findOneAndUpdate(
      { _id: oid(id), status: 'QUOTATION' },
      { $set: patch },
      { new: true },
    ).lean();
    return d ? toPo(d) : null;
  }

  async confirmQuotation(id: string, at: Date): Promise<PurchaseOrder | null> {
    if (!valid(id)) return null;
    const d = await PurchaseOrderModel.findOneAndUpdate(
      { _id: oid(id), status: 'QUOTATION' },
      { $set: { status: 'CONFIRMED', confirmedAt: at } },
      { new: true },
    ).lean();
    return d ? toPo(d) : null;
  }

  async setPoStatus(id: string, status: PoStatus): Promise<void> {
    await PurchaseOrderModel.updateOne({ _id: oid(id) }, { $set: { status } });
  }

  async addReceived(poId: string, variantId: string, quantity: number): Promise<void> {
    await PurchaseOrderModel.updateOne(
      { _id: oid(poId) },
      { $inc: { 'lines.$[l].receivedQuantity': quantity } },
      { arrayFilters: [{ 'l.variantId': variantId }] },
    );
  }

  async takeBackReceived(poId: string, variantId: string, quantity: number): Promise<void> {
    const po = await PurchaseOrderModel.findById(oid(poId)).lean();
    let left = quantity;
    for (const l of (po?.lines ?? []).filter((x) => x.variantId === variantId)) {
      const take = Math.min(l.receivedQuantity, left);
      if (take <= 0) continue;
      await PurchaseOrderModel.updateOne({ _id: oid(poId), 'lines._id': l._id }, { $inc: { 'lines.$.receivedQuantity': -take } });
      left -= take;
    }
  }

  async receivedOrders(limit: number): Promise<PurchaseOrder[]> {
    const docs = await PurchaseOrderModel.find({ 'lines.receivedQuantity': { $gt: 0 } }).sort({ createdAt: -1 }).limit(limit).lean();
    return docs.map(toPo);
  }

  async listPo(f: Parameters<PurchaseRepositoryPort['listPo']>[0], page: { page: number; pageSize: number }) {
    const filter: Record<string, unknown> = {};
    if (f.status) filter['status'] = f.status;
    if (f.vendorId) filter['vendorId'] = f.vendorId;
    // A linked sales order means a BOQ made it, stored source or not.
    if (f.source === 'BOQ') filter['$and'] = [{ $or: [{ source: 'BOQ' }, { salesOrderId: { $ne: null } }] }];
    if (f.source === 'MANUAL') Object.assign(filter, { salesOrderId: null, source: { $ne: 'BOQ' } });
    const or: Record<string, unknown>[] = [];
    if (f.search) {
      const rx = new RegExp(escapeRegex(f.search), 'i');
      or.push({ number: rx }, { 'customer.name': rx });
    }
    if (f.vendorIds) or.push({ vendorId: { $in: f.vendorIds } });
    if (or.length > 0) filter['$or'] = or;
    const [docs, total] = await Promise.all([
      PurchaseOrderModel.find(filter)
        .sort({ createdAt: -1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      PurchaseOrderModel.countDocuments(filter),
    ]);
    return { items: docs.map(toPo), total };
  }

  async createReceipt(input: NewReceipt): Promise<Receipt> {
    return toReceipt(await ReceiptModel.create(input));
  }

  async findReceipt(id: string): Promise<Receipt | null> {
    if (!valid(id)) return null;
    const d = await ReceiptModel.findById(id).lean();
    return d ? toReceipt(d) : null;
  }

  async receiptsOfPo(poId: string): Promise<Receipt[]> {
    return (await ReceiptModel.find({ poId }).sort({ createdAt: 1 }).lean()).map(toReceipt);
  }

  async orderRefs(): Promise<OrderRef[]> {
    const docs = await PurchaseOrderModel.find({}, { number: 1, vendorId: 1, projectId: 1 }).lean();
    return docs.map((d) => ({ id: String(d._id), number: d.number, partyId: d.vendorId, partyName: null, projectId: d.projectId ?? null }));
  }

  async receiptIndex() {
    const docs = await ReceiptModel.find({}, { poId: 1, 'lines.variantId': 1 }).lean();
    return docs.map((d) => ({ orderId: d.poId, variantIds: d.lines.map((l) => l.variantId) }));
  }

  async listReceipts(f: Parameters<PurchaseRepositoryPort['listReceipts']>[0], page: { page: number; pageSize: number }) {
    const and = movementConditions(f, 'poId');
    let status = f.status;
    if (status === 'PARTIAL' || status === 'FULL') {
      // Match the original receipt lines before pagination, independent of later backorders.
      const short = {
        $anyElementTrue: [{
          $map: {
            input: '$lines',
            as: 'line',
            in: { $gt: [{ $subtract: ['$$line.expected', '$$line.received'] }, 1e-9] },
          },
        }],
      };
      and.push({ $expr: { $eq: [short, status === 'PARTIAL'] } });
      status = 'DONE';
    }
    const filter = { ...(status ? { status } : {}), ...(and.length ? { $and: and } : {}) };
    const [docs, total] = await Promise.all([
      ReceiptModel.find(filter)
        .sort({ createdAt: -1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      ReceiptModel.countDocuments(filter),
    ]);
    return { items: docs.map(toReceipt), total };
  }

  async claimReceipt(
    id: string,
    done: Parameters<PurchaseRepositoryPort['claimReceipt']>[1],
  ): Promise<Receipt | null> {
    if (!valid(id)) return null;
    const current = await ReceiptModel.findOne({ _id: oid(id), status: 'READY' });
    if (!current) return null;
    const got = new Map(done.received.map((r) => [r.lineId, r.quantity]));
    const lines = current.lines.map((l) => ({
      _id: l._id,
      productId: l.productId,
      variantId: l.variantId,
      expected: l.expected,
      received: got.get(String(l._id)) ?? 0,
    }));
    const d = await ReceiptModel.findOneAndUpdate(
      { _id: oid(id), status: 'READY' },
      { $set: { status: 'DONE', locationId: done.locationId, doneById: done.doneById, doneAt: done.at, lines } },
      { new: true },
    ).lean();
    return d ? toReceipt(d) : null;
  }

  async cancelReceipt(id: string): Promise<Receipt | null> {
    if (!valid(id)) return null;
    const d = await ReceiptModel.findOneAndUpdate(
      { _id: oid(id), status: 'READY' },
      { $set: { status: 'CANCELLED' } },
      { new: true },
    ).lean();
    return d ? toReceipt(d) : null;
  }
}
