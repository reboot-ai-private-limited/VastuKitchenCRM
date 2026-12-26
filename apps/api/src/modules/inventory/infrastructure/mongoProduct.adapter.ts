import { Types } from 'mongoose';
import { escapeRegex, isDuplicateKey } from '@/shared/db/mongoErrors.js';
import type {
  ImageRef,
  Move,
  MoveInput,
  MoveOutcome,
  NewProduct,
  NewVariant,
  Product,
  ProductFilter,
  ProductPatch,
  ProductRepositoryPort,
  ProductWrite,
  QuantRow,
  StockEnginePort,
  StockLevel,
  Variant,
} from '../domain/product.entity.js';
import {
  MoveModel,
  ProductModel,
  QuantModel,
  type ImageRefDoc,
  type MoveDoc,
  type ProductDoc,
  type VariantDoc,
} from './product.schema.js';

const oid = (id: string) => new Types.ObjectId(id);
const imageOf = (i: ImageRefDoc | null | undefined): ImageRef | null =>
  i ? { publicId: i.publicId, width: i.width ?? null, height: i.height ?? null, bytes: i.bytes ?? null } : null;

const toVariant = (v: VariantDoc): Variant => ({
  id: String(v._id),
  code: v.code,
  brandId: v.brandId,
  size: v.size,
  color: v.color,
  dimension: v.dimension,
  packs: (v.packs ?? []).map((x) => ({ unitId: x.unitId, size: x.size })),
  thickness: v.thickness ?? null,
  height: v.height ?? null,
  sizeUnit: v.sizeUnit ?? 'ft',
  length: v.length ?? null,
  width: v.width ?? null,
  salePrice: v.salePrice,
  costPrice: v.costPrice,
  image: imageOf(v.image),
  archived: v.archived,
});

const toProduct = (d: ProductDoc & { _id: unknown }): Product => ({
  id: String(d._id),
  name: d.name,
  categoryId: d.categoryId,
  unitId: d.unitId,
  gstId: d.gstId,
  vendorId: d.vendorId,
  minLevel: d.minLevel,
  salePrice: d.salePrice,
  costPrice: d.costPrice,
  image: imageOf(d.image),
  archived: d.archived,
  canBeCut: d.canBeCut ?? false,
  cutType: d.cutType ?? 'LENGTH',
  cutRule: d.cutRule,
  priceUnitId: d.priceUnitId ?? null,
  variants: d.variants.map(toVariant),
  updatedAt: d.updatedAt,
});

const variantDoc = (v: NewVariant) => ({
  ...(v.id && Types.ObjectId.isValid(v.id) ? { _id: oid(v.id) } : {}),
  code: v.code,
  brandId: v.brandId,
  size: v.size,
  color: v.color,
  dimension: v.dimension,
  ...(v.packs !== undefined ? { packs: v.packs } : {}),
  ...(v.thickness !== undefined ? { thickness: v.thickness } : {}),
  ...(v.height !== undefined ? { height: v.height } : {}),
  ...(v.sizeUnit !== undefined ? { sizeUnit: v.sizeUnit ?? 'ft' } : {}),
  ...(v.length !== undefined ? { length: v.length } : {}),
  ...(v.width !== undefined ? { width: v.width } : {}),
  salePrice: v.salePrice,
  costPrice: v.costPrice,
  ...(v.image !== undefined ? { image: v.image } : {}),
  archived: v.archived ?? false,
});

/** The code named by a duplicate-key error, when Mongo says which one. */
const dupCode = (err: unknown): string | undefined => {
  const value = (err as { keyValue?: Record<string, unknown> }).keyValue?.['variants.code'];
  return typeof value === 'string' ? value : undefined;
};

export class MongoProductRepository implements ProductRepositoryPort {
  async create(input: NewProduct): Promise<ProductWrite> {
    try {
      const doc = await ProductModel.create({
        ...input,
        variants: input.variants.map(variantDoc),
      });
      return { ok: true, product: toProduct(doc) };
    } catch (err) {
      if (isDuplicateKey(err)) {
        const code = dupCode(err);
        return { ok: false, reason: 'DUPLICATE_CODE', ...(code ? { code } : {}) };
      }
      throw err;
    }
  }

  async update(id: string, patch: ProductPatch): Promise<ProductWrite> {
    if (!Types.ObjectId.isValid(id)) return { ok: false, reason: 'NOT_FOUND' };
    const { variants, ...rest } = patch;
    try {
      const doc = await ProductModel.findById(id);
      if (!doc) return { ok: false, reason: 'NOT_FOUND' };
      doc.set(rest);
      if (variants) {
        for (const v of variants) {
          const existing = v.id ? doc.variants.find((x) => String(x._id) === v.id) : undefined;
          if (existing) Object.assign(existing, variantDoc(v));
          else doc.variants.push(variantDoc({ ...v, id: undefined as never }) as never);
        }
      }
      await doc.save();
      return { ok: true, product: toProduct(doc) };
    } catch (err) {
      if (isDuplicateKey(err)) {
        const code = dupCode(err);
        return { ok: false, reason: 'DUPLICATE_CODE', ...(code ? { code } : {}) };
      }
      throw err;
    }
  }

  async find(id: string): Promise<Product | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await ProductModel.findById(id).lean();
    return doc ? toProduct(doc) : null;
  }

  async imageInUse(publicId: string): Promise<boolean> {
    return (await ProductModel.exists({ $or: [{ 'image.publicId': publicId }, { 'variants.image.publicId': publicId }] })) !== null;
  }

  async findByVariantId(variantId: string): Promise<Product | null> {
    if (!Types.ObjectId.isValid(variantId)) return null;
    const doc = await ProductModel.findOne({ 'variants._id': oid(variantId) }).lean();
    return doc ? toProduct(doc) : null;
  }

  async findByVariantIds(variantIds: string[]): Promise<Product[]> {
    const valid = variantIds.filter((i) => Types.ObjectId.isValid(i));
    if (valid.length === 0) return [];
    return (await ProductModel.find({ 'variants._id': { $in: valid.map(oid) } }).lean()).map(toProduct);
  }

  async findByIds(ids: string[]): Promise<Product[]> {
    const valid = ids.filter((i) => Types.ObjectId.isValid(i));
    if (valid.length === 0) return [];
    return (await ProductModel.find({ _id: { $in: valid.map(oid) } }).lean()).map(toProduct);
  }

  private filterOf(f: ProductFilter): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    if (!f.includeArchived) filter['archived'] = false;
    if (f.categoryId) filter['categoryId'] = f.categoryId;
    if (f.ids) filter['_id'] = { $in: f.ids.filter((i) => Types.ObjectId.isValid(i)).map(oid) };
    if (f.search) {
      const rx = new RegExp(escapeRegex(f.search), 'i');
      filter['$or'] = [{ name: rx }, { 'variants.code': rx }];
    }
    return filter;
  }

  async list(f: ProductFilter, page: { page: number; pageSize: number }) {
    const filter = this.filterOf(f);
    const [docs, total] = await Promise.all([
      ProductModel.find(filter)
        .sort({ name: 1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      ProductModel.countDocuments(filter),
    ]);
    return { items: docs.map(toProduct), total };
  }

  async searchVariants(search: string | undefined, limit: number): Promise<Product[]> {
    const docs = await ProductModel.find(this.filterOf({ search, includeArchived: false }))
      .sort({ name: 1 })
      .limit(limit)
      .lean();
    return docs.map(toProduct);
  }

  async ofUnit(unitId: string): Promise<Product[]> {
    return (await ProductModel.find({ unitId }).lean()).map(toProduct);
  }

  async colors(): Promise<string[]> {
    const found = (await ProductModel.distinct('variants.color', { archived: false })) as (string | null)[];
    return found.filter((c): c is string => !!c).sort();
  }

  async listLive(): Promise<Product[]> {
    return (await ProductModel.find({ archived: false }).lean()).map(toProduct);
  }
}

const toMove = (d: MoveDoc & { _id: unknown }): Move => ({
  id: String(d._id),
  productId: d.productId,
  variantId: d.variantId,
  type: d.type,
  qty: d.qty,
  fromLocationId: d.fromLocationId,
  toLocationId: d.toLocationId,
  balanceAfter: d.balanceAfter,
  note: d.note,
  byId: d.byId,
  at: d.at,
});

export class MongoStockEngine implements StockEnginePort {
  /**
   * Adds `delta` (may be negative) to one location. A decrease only takes what is free
   * (quantity minus reserved), unless `fromReserved`: then it uses up that much of the reservation too.
   */
  private async bump(variantId: string, locationId: string, delta: number, fromReserved = false): Promise<boolean> {
    if (delta >= 0) {
      await QuantModel.updateOne({ variantId, locationId }, { $inc: { qty: delta } }, { upsert: true });
      return true;
    }
    const n = -delta;
    const res = fromReserved
      ? await QuantModel.updateOne(
          { variantId, locationId, qty: { $gte: n }, reserved: { $gte: n } },
          { $inc: { qty: -n, reserved: -n } },
        )
      : await QuantModel.updateOne(
          { variantId, locationId, $expr: { $gte: [{ $subtract: ['$qty', '$reserved'] }, n] } },
          { $inc: { qty: -n } },
        );
    return res.modifiedCount === 1;
  }

  async flows(variantIds: string[], from: Date, to: Date): Promise<Map<string, { in: number; out: number }>> {
    const out = new Map<string, { in: number; out: number }>(variantIds.map((v) => [v, { in: 0, out: 0 }]));
    if (variantIds.length === 0 || to <= from) return out;
    const rows = await MoveModel.aggregate<{ _id: string; in: number; out: number }>([
      { $match: { variantId: { $in: variantIds }, at: { $gte: from, $lt: to } } },
      {
        $group: {
          _id: '$variantId',
          in: { $sum: { $cond: [{ $and: [{ $eq: ['$fromLocationId', null] }, { $ne: ['$toLocationId', null] }] }, '$qty', 0] } },
          out: { $sum: { $cond: [{ $and: [{ $eq: ['$toLocationId', null] }, { $ne: ['$fromLocationId', null] }] }, '$qty', 0] } },
        },
      },
    ]);
    for (const r of rows) out.set(r._id, { in: r.in, out: r.out });
    return out;
  }

  async levels(variantIds: string[]): Promise<Map<string, StockLevel>> {
    const out = new Map<string, StockLevel>(variantIds.map((v) => [v, { onHand: 0, reserved: 0 }]));
    if (variantIds.length === 0) return out;
    const rows = await QuantModel.aggregate<{ _id: string; qty: number; reserved: number }>([
      { $match: { variantId: { $in: variantIds } } },
      { $group: { _id: '$variantId', qty: { $sum: '$qty' }, reserved: { $sum: '$reserved' } } },
    ]);
    for (const r of rows) out.set(r._id, { onHand: r.qty, reserved: r.reserved });
    return out;
  }

  async onHand(variantIds: string[]): Promise<Map<string, number>> {
    const levels = await this.levels(variantIds);
    return new Map([...levels].map(([k, v]) => [k, v.onHand]));
  }

  async quants(variantIds: string[]): Promise<QuantRow[]> {
    if (variantIds.length === 0) return [];
    const rows = await QuantModel.find({ variantId: { $in: variantIds }, qty: { $gt: 0 } }).lean();
    return rows.map((r) => ({ variantId: r.variantId, locationId: r.locationId, qty: r.qty, reserved: r.reserved ?? 0 }));
  }

  async quantsAt(locationId: string): Promise<QuantRow[]> {
    const rows = await QuantModel.find({ locationId, qty: { $gt: 0 } }).lean();
    return rows.map((r) => ({ variantId: r.variantId, locationId: r.locationId, qty: r.qty, reserved: r.reserved ?? 0 }));
  }

  async allQuants(): Promise<QuantRow[]> {
    const rows = await QuantModel.find({ qty: { $gt: 0 } }).lean();
    return rows.map((r) => ({ variantId: r.variantId, locationId: r.locationId, qty: r.qty, reserved: r.reserved ?? 0 }));
  }

  async movesBetween(from: Date, to: Date): Promise<Move[]> {
    return (await MoveModel.find({ at: { $gte: from, $lt: to } }).lean()).map(toMove);
  }

  async usage(variantIds: string[], locationIds: string[] | null) {
    const out = new Map<string, { lastUsed: Date | null; firstIn: Date | null }>();
    if (variantIds.length === 0) return out;
    const at = locationIds ? { $in: locationIds } : { $ne: null };
    const variant = { variantId: { $in: variantIds } };
    const [used, arrived] = await Promise.all([
      MoveModel.aggregate<{ _id: string; at: Date }>([
        { $match: { ...variant, type: { $in: ['DELIVERY', 'MANUAL_OUT', 'CUT'] }, fromLocationId: at } },
        { $group: { _id: '$variantId', at: { $max: '$at' } } },
      ]),
      MoveModel.aggregate<{ _id: string; at: Date }>([
        // With no locations picked, a move between two of ours is not an arrival.
        { $match: { ...variant, toLocationId: at, ...(locationIds ? {} : { fromLocationId: null }) } },
        { $group: { _id: '$variantId', at: { $min: '$at' } } },
      ]),
    ]);
    for (const v of variantIds) out.set(v, { lastUsed: null, firstIn: null });
    for (const r of used) out.get(r._id)!.lastUsed = r.at;
    for (const r of arrived) out.get(r._id)!.firstIn = r.at;
    return out;
  }

  async reserve(variantId: string, quantity: number): Promise<{ locationId: string; quantity: number }[]> {
    const got: { locationId: string; quantity: number }[] = [];
    let left = quantity;
    for (let attempt = 0; attempt < 3 && left > 0; attempt += 1) {
      const rows = (await QuantModel.find({ variantId }).lean())
        .map((r) => ({ locationId: r.locationId, free: r.qty - (r.reserved ?? 0) }))
        .filter((r) => r.free > 0)
        .sort((a, b) => b.free - a.free);
      if (rows.length === 0) break;
      for (const row of rows) {
        if (left <= 0) break;
        const take = Math.min(left, row.free);
        // Guarded: only if that much is still free there, so two reservers can never both have it.
        const res = await QuantModel.updateOne(
          { variantId, locationId: row.locationId, $expr: { $gte: [{ $subtract: ['$qty', '$reserved'] }, take] } },
          { $inc: { reserved: take } },
        );
        if (res.modifiedCount === 1) {
          left -= take;
          const mine = got.find((g) => g.locationId === row.locationId);
          if (mine) mine.quantity += take;
          else got.push({ locationId: row.locationId, quantity: take });
        }
      }
    }
    return got;
  }

  async release(variantId: string, locationId: string, quantity: number): Promise<void> {
    if (quantity <= 0) return;
    await QuantModel.updateOne({ variantId, locationId, reserved: { $gte: quantity } }, { $inc: { reserved: -quantity } });
  }

  private async record(input: MoveInput): Promise<MoveOutcome> {
    const balance = (await this.onHand([input.variantId])).get(input.variantId) ?? 0;
    try {
      const doc = await MoveModel.create({
        productId: input.productId,
        variantId: input.variantId,
        type: input.type,
        qty: input.qty,
        fromLocationId: input.fromLocationId,
        toLocationId: input.toLocationId,
        balanceAfter: balance,
        note: input.note,
        byId: input.byId,
        at: input.at,
        requestId: input.requestId ?? null,
      });
      return { ok: true, move: toMove(doc) };
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, reason: 'DUPLICATE' };
      throw err;
    }
  }

  async applyMove(input: MoveInput): Promise<MoveOutcome> {
    if (input.requestId) {
      const seen = await MoveModel.findOne({ requestId: input.requestId }).lean();
      if (seen) return { ok: true, move: toMove(seen) };
    }
    const reserved = input.fromReserved ?? false;
    if (input.fromLocationId && !(await this.bump(input.variantId, input.fromLocationId, -input.qty, reserved))) {
      const q = await QuantModel.findOne({ variantId: input.variantId, locationId: input.fromLocationId }).lean();
      return { ok: false, reason: 'INSUFFICIENT', available: Math.max(0, (q?.qty ?? 0) - (reserved ? 0 : (q?.reserved ?? 0))) };
    }
    if (input.toLocationId) await this.bump(input.variantId, input.toLocationId, input.qty);
    const out = await this.record(input);
    if (!out.ok) {
      // Another copy of this request won: undo what this one did.
      if (input.toLocationId) await this.bump(input.variantId, input.toLocationId, -input.qty);
      if (input.fromLocationId) {
        await QuantModel.updateOne(
          { variantId: input.variantId, locationId: input.fromLocationId },
          { $inc: { qty: input.qty, ...(reserved ? { reserved: input.qty } : {}) } },
        );
      }
      const first = input.requestId ? await MoveModel.findOne({ requestId: input.requestId }).lean() : null;
      return first ? { ok: true, move: toMove(first) } : out;
    }
    return out;
  }

  async count(input: Parameters<StockEnginePort['count']>[0]): Promise<MoveOutcome | { ok: true; move: null }> {
    if (input.requestId) {
      const seen = await MoveModel.findOne({ requestId: input.requestId }).lean();
      if (seen) return { ok: true, move: toMove(seen) };
    }
    let before;
    try {
      // Never count below what is already promised to a delivery; that would break the promise.
      before = await QuantModel.findOneAndUpdate(
        { variantId: input.variantId, locationId: input.locationId, reserved: { $lte: input.counted } },
        { $set: { qty: input.counted } },
        { upsert: true, new: false },
      );
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, reason: 'RESERVED' };
      throw err;
    }
    const delta = input.counted - (before?.qty ?? 0);
    if (delta === 0) return { ok: true, move: null };
    return this.record({
      productId: input.productId,
      variantId: input.variantId,
      type: 'COUNT',
      qty: Math.abs(delta),
      // A surplus appears from nowhere, a shortage leaves to nowhere: the count correction.
      fromLocationId: delta < 0 ? input.locationId : null,
      toLocationId: delta > 0 ? input.locationId : null,
      note: input.note,
      byId: input.byId,
      at: input.at,
      requestId: input.requestId,
    });
  }

  async listMoves(productId: string, page: { page: number; pageSize: number }, opts: { totalOnly?: boolean } = {}) {
    const filter = { productId, ...(opts.totalOnly ? { type: { $ne: 'TRANSFER' } } : {}) };
    const [docs, total] = await Promise.all([
      MoveModel.find(filter)
        .sort({ at: -1, _id: -1 })
        .skip((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .lean(),
      MoveModel.countDocuments(filter),
    ]);
    return { items: docs.map(toMove), total };
  }
}
