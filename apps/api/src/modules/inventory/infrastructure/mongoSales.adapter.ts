import { movementConditions } from './movementQuery.js';
import type { OrderRef } from '../domain/listFilter.js';
import { Types } from 'mongoose';
import type { SoStatus } from '@vastu/contracts';
import { escapeRegex } from '@/shared/db/mongoErrors.js';
import type {
  Delivery,
  NewDelivery,
  NewSo,
  Reservation,
  SalesOrder,
  SalesRepositoryPort,
  SoPatch,
} from '../domain/sales.entity.js';
import { CounterModel } from './purchase.schema.js';
import {
  DeliveryModel,
  SalesOrderModel,
  type DeliveryDoc,
  type SalesOrderDoc,
} from './sales.schema.js';

/** How many pieces fit along one side; the same slack as `cutsFrom`. */
const along = (from: unknown, piece: unknown) => ({ $floor: { $divide: [{ $add: [from, 0.001] }, piece] } });
/** Stock units a line stands for: its quantity, or for cut lines the bars or sheets they are cut from. */
const units = (field: string) => ({
  $cond: [
    { $gt: ['$lines.cutLength', 0] },
    {
      $ceil: {
        $divide: [
          field,
          {
            $max: [
              1,
              {
                $cond: [
                  { $gt: ['$lines.cutWidth', 0] },
                  {
                    $max: [
                      { $multiply: [along('$lines.barLength', '$lines.cutLength'), along('$lines.barWidth', '$lines.cutWidth')] },
                      { $multiply: [along('$lines.barLength', '$lines.cutWidth'), along('$lines.barWidth', '$lines.cutLength')] },
                    ],
                  },
                  along('$lines.barLength', '$lines.cutLength'),
                ],
              },
            ],
          },
        ],
      },
    },
    field,
  ],
});
const oid = (id: string) => new Types.ObjectId(id);
const valid = (id: string) => Types.ObjectId.isValid(id);

const toSo = (d: SalesOrderDoc & { _id: unknown }): SalesOrder => ({
  id: String(d._id),
  number: d.number,
  customer: { id: d.customer.id ?? null, name: d.customer.name, phone: d.customer.phone ?? null, address: d.customer.address ?? null },
  projectId: d.projectId,
  source: d.source ?? 'MANUAL',
  status: d.status,
  deliveryDate: d.deliveryDate,
  note: d.note,
  lines: d.lines.map((l) => ({
    id: String(l._id),
    productId: l.productId,
    variantId: l.variantId,
    quantity: l.quantity,
    freeQuantity: l.freeQuantity,
    deliveredQuantity: l.deliveredQuantity,
    unitPrice: l.unitPrice,
    discountPercent: l.discountPercent,
    gstPercent: l.gstPercent,
    per: l.per ?? 1,
    perName: l.perName ?? null,
    entry: l.entry ? { name: l.entry.name, size: l.entry.size } : null,
    cutLength: l.cutLength ?? null,
    cutUnit: l.cutUnit ?? 'ft',
    cutWidth: l.cutWidth ?? null,
    barWidth: l.barWidth ?? null,
    barLength: l.barLength ?? null,
  })),
  createdById: d.createdById,
  charges: (d.charges ?? []).map((c) => ({ label: c.label, amount: c.amount, gstPercent: c.gstPercent })),
  createdAt: d.createdAt,
  confirmedAt: d.confirmedAt,
});

const toDelivery = (d: DeliveryDoc & { _id: unknown }): Delivery => ({
  id: String(d._id),
  number: d.number,
  soId: d.soId,
  status: d.status,
  early: d.early ? { reason: d.early.reason, byId: d.early.byId, at: d.early.at } : null,
  lines: d.lines.map((l) => ({
    id: String(l._id),
    productId: l.productId,
    variantId: l.variantId,
    expected: l.expected,
    reservations: l.reservations.map((r) => ({ locationId: r.locationId, quantity: r.quantity })),
    delivered: l.delivered,
    cutLength: l.cutLength ?? null,
    barLength: l.barLength ?? null,
    cutWidth: l.cutWidth ?? null,
    barWidth: l.barWidth ?? null,
  })),
  doneAt: d.doneAt,
  doneById: d.doneById,
  createdAt: d.createdAt,
});

export class MongoSalesRepository implements SalesRepositoryPort {
  async outgoingByVariant(variantIds: string[], includeDrafts: boolean): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (variantIds.length === 0) return out;
    const add = (rows: { _id: string; n: number }[]) => {
      for (const r of rows) out.set(r._id, (out.get(r._id) ?? 0) + r.n);
    };
    add(
      await DeliveryModel.aggregate<{ _id: string; n: number }>([
        { $match: { status: 'READY', 'lines.variantId': { $in: variantIds } } },
        { $unwind: '$lines' },
        { $match: { 'lines.variantId': { $in: variantIds } } },
        { $group: { _id: '$lines.variantId', n: { $sum: units('$lines.expected') } } },
      ]),
    );
    if (includeDrafts) {
      add(
        await SalesOrderModel.aggregate<{ _id: string; n: number }>([
          { $match: { status: 'QUOTATION', 'lines.variantId': { $in: variantIds } } },
          { $unwind: '$lines' },
          { $match: { 'lines.variantId': { $in: variantIds } } },
          { $group: { _id: '$lines.variantId', n: { $sum: units('$lines.quantity') } } },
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

  async createSo(input: NewSo): Promise<SalesOrder> {
    return toSo(await SalesOrderModel.create(input));
  }
  async findSo(id: string): Promise<SalesOrder | null> {
    if (!valid(id)) return null;
    const d = await SalesOrderModel.findById(id).lean();
    return d ? toSo(d) : null;
  }
  async updateQuotation(id: string, patch: SoPatch): Promise<SalesOrder | null> {
    if (!valid(id)) return null;
    const d = await SalesOrderModel.findOneAndUpdate({ _id: oid(id), status: 'QUOTATION' }, { $set: patch }, { new: true }).lean();
    return d ? toSo(d) : null;
  }
  async confirmQuotation(id: string, at: Date): Promise<SalesOrder | null> {
    if (!valid(id)) return null;
    const d = await SalesOrderModel.findOneAndUpdate(
      { _id: oid(id), status: 'QUOTATION' },
      { $set: { status: 'CONFIRMED', confirmedAt: at } },
      { new: true },
    ).lean();
    return d ? toSo(d) : null;
  }
  async hasOpenCutLines(variantIds: string[]): Promise<boolean> {
    return !!(await SalesOrderModel.exists({
      status: { $in: ['QUOTATION', 'CONFIRMED', 'PARTLY_DELIVERED'] },
      lines: { $elemMatch: { variantId: { $in: variantIds }, cutLength: { $gt: 0 } } },
    }));
  }
  async setSoStatus(id: string, status: SoStatus): Promise<void> {
    await SalesOrderModel.updateOne({ _id: oid(id) }, { $set: { status } });
  }
  async addDelivered(soId: string, variantId: string, quantity: number, cutLength: number | null = null, cutWidth: number | null = null): Promise<void> {
    // A product can be on several lines: fill them in order, never past what each line asked for.
    const so = await SalesOrderModel.findById(oid(soId)).lean();
    let left = quantity;
    for (const l of (so?.lines ?? []).filter((x) => x.variantId === variantId && (x.cutLength ?? null) === cutLength && (x.cutWidth ?? null) === cutWidth)) {
      const put = Math.min(Math.max(0, l.quantity - l.deliveredQuantity), left);
      if (put <= 0) continue;
      await SalesOrderModel.updateOne({ _id: oid(soId), 'lines._id': l._id }, { $inc: { 'lines.$.deliveredQuantity': put } });
      left -= put;
    }
  }
  async takeBackDelivered(soId: string, variantId: string, quantity: number): Promise<void> {
    const so = await SalesOrderModel.findById(oid(soId)).lean();
    let left = quantity;
    // Cut lengths are never returned whole.
    for (const l of (so?.lines ?? []).filter((x) => x.variantId === variantId && !x.cutLength)) {
      const take = Math.min(l.deliveredQuantity, left);
      if (take <= 0) continue;
      await SalesOrderModel.updateOne({ _id: oid(soId), 'lines._id': l._id }, { $inc: { 'lines.$.deliveredQuantity': -take } });
      left -= take;
    }
  }
  async deliveredOrders(limit: number): Promise<SalesOrder[]> {
    const docs = await SalesOrderModel.find({ 'lines.deliveredQuantity': { $gt: 0 } }).sort({ createdAt: -1 }).limit(limit).lean();
    return docs.map(toSo);
  }
  async listSo(f: Parameters<SalesRepositoryPort['listSo']>[0], page: { page: number; pageSize: number }) {
    const filter: Record<string, unknown> = {};
    if (f.status) filter['status'] = f.status;
    if (f.projectId) filter['projectId'] = f.projectId;
    if (f.source) filter['source'] = f.source === 'BOQ' ? 'BOQ' : { $ne: 'BOQ' };
    if (f.search) {
      const rx = new RegExp(escapeRegex(f.search), 'i');
      filter['$or'] = [{ number: rx }, { 'customer.name': rx }];
    }
    const [docs, total] = await Promise.all([
      SalesOrderModel.find(filter).sort({ createdAt: -1 }).skip((page.page - 1) * page.pageSize).limit(page.pageSize).lean(),
      SalesOrderModel.countDocuments(filter),
    ]);
    return { items: docs.map(toSo), total };
  }

  async createDelivery(input: NewDelivery): Promise<Delivery> {
    return toDelivery(await DeliveryModel.create(input));
  }
  async findDelivery(id: string): Promise<Delivery | null> {
    if (!valid(id)) return null;
    const d = await DeliveryModel.findById(id).lean();
    return d ? toDelivery(d) : null;
  }
  async deliveriesOfSo(soId: string): Promise<Delivery[]> {
    return (await DeliveryModel.find({ soId }).sort({ createdAt: 1 }).lean()).map(toDelivery);
  }
  async soProjects(): Promise<{ id: string; projectId: string }[]> {
    const docs = await SalesOrderModel.find({ projectId: { $ne: null } }, { projectId: 1 }).lean();
    return docs.map((d) => ({ id: String(d._id), projectId: String(d.projectId) }));
  }
  async orderRefs(): Promise<OrderRef[]> {
    const docs = await SalesOrderModel.find({}, { number: 1, customer: 1, projectId: 1 }).lean();
    return docs.map((d) => ({ id: String(d._id), number: d.number, partyId: d.customer.id ?? null, partyName: d.customer.name, projectId: d.projectId ?? null }));
  }
  async deliveryIndex() {
    const docs = await DeliveryModel.find({}, { soId: 1, 'lines.variantId': 1 }).lean();
    return docs.map((d) => ({ orderId: d.soId, variantIds: d.lines.map((l) => l.variantId) }));
  }
  async listDeliveries(f: Parameters<SalesRepositoryPort['listDeliveries']>[0], page: { page: number; pageSize: number }) {
    const and = [...(f.excludeSoIds?.length ? [{ soId: { $nin: f.excludeSoIds } }] : []), ...movementConditions(f, 'soId')];
    const filter = { ...(f.status ? { status: f.status } : {}), ...(and.length ? { $and: and } : {}) };
    const [docs, total] = await Promise.all([
      DeliveryModel.find(filter).sort({ createdAt: -1 }).skip((page.page - 1) * page.pageSize).limit(page.pageSize).lean(),
      DeliveryModel.countDocuments(filter),
    ]);
    return { items: docs.map(toDelivery), total };
  }
  async readyDeliveriesFor(variantIds: string[]): Promise<Delivery[]> {
    return (
      await DeliveryModel.find({ status: 'READY', 'lines.variantId': { $in: variantIds } }).sort({ createdAt: 1 }).lean()
    ).map(toDelivery);
  }
  async addReservations(deliveryId: string, lineId: string, reservations: Reservation[]): Promise<boolean> {
    if (reservations.length === 0) return true;
    const res = await DeliveryModel.updateOne(
      { _id: oid(deliveryId), status: 'READY', 'lines._id': oid(lineId) },
      { $push: { 'lines.$.reservations': { $each: reservations } } },
    );
    return res.modifiedCount === 1;
  }
  async claimDelivery(
    id: string,
    done: Parameters<SalesRepositoryPort['claimDelivery']>[1],
  ): Promise<{ before: Delivery; after: Delivery } | null> {
    if (!valid(id)) return null;
    const current = await DeliveryModel.findOne({ _id: oid(id), status: 'READY' });
    if (!current) return null;
    const got = new Map(done.delivered.map((x) => [x.lineId, x.quantity]));
    const lines = current.lines.map((l) => ({
      _id: l._id,
      productId: l.productId,
      variantId: l.variantId,
      expected: l.expected,
      reservations: l.reservations,
      delivered: got.get(String(l._id)) ?? 0,
      cutLength: l.cutLength ?? null,
      barLength: l.barLength ?? null,
      cutWidth: l.cutWidth ?? null,
      barWidth: l.barWidth ?? null,
    }));
    const before = toDelivery(current.toObject());
    const after = await DeliveryModel.findOneAndUpdate(
      { _id: oid(id), status: 'READY' },
      { $set: { status: 'DONE', doneById: done.doneById, doneAt: done.at, lines, early: done.early ?? null } },
      { new: true },
    ).lean();
    return after ? { before, after: toDelivery(after) } : null;
  }
  async trimExpected(deliveryId: string, lineId: string, by: number): Promise<Reservation[] | null> {
    if (!valid(deliveryId)) return null;
    const cur = await DeliveryModel.findOne({ _id: oid(deliveryId), status: 'READY' }).lean();
    if (!cur) return null;
    const freed: Reservation[] = [];
    const lines = cur.lines.map((l) => {
      if (String(l._id) !== lineId) return l;
      const expected = Math.max(0, l.expected - by);
      let extra = l.reservations.reduce((sum, r) => sum + r.quantity, 0) - expected;
      const kept: Reservation[] = [];
      for (const r of [...l.reservations].reverse()) {
        const give = Math.min(extra, r.quantity);
        if (give > 0) freed.push({ locationId: r.locationId, quantity: give });
        extra -= give;
        if (r.quantity - give > 0) kept.unshift({ locationId: r.locationId, quantity: r.quantity - give });
      }
      return { ...l, expected, reservations: kept };
    });
    const res = await DeliveryModel.updateOne({ _id: oid(deliveryId), status: 'READY' }, { $set: { lines } });
    return res.modifiedCount === 1 ? freed : null;
  }
  async cancelDelivery(id: string): Promise<Delivery | null> {
    if (!valid(id)) return null;
    const d = await DeliveryModel.findOneAndUpdate(
      { _id: oid(id), status: 'READY' },
      { $set: { status: 'CANCELLED' } },
      { new: false },
    ).lean();
    return d ? toDelivery(d) : null;
  }
}
