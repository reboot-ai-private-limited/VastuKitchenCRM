import type { MovementFilter } from '../../domain/listFilter.js';
import type { AuditPublicContract, AuditRecordInput } from '@/modules/audit/audit.public.js';
import type {
  Master,
  MasterPatch,
  MasterRepositoryPort,
  MasterWrite,
  NewMaster,
} from '../../domain/master.entity.js';

/** The order, product and text parts of a `MovementFilter` (dates are left to Mongo). */
function fakeMatches(f: MovementFilter, orderId: string, number: string, lines: { variantId: string }[]) {
  if (f.orderIds && !f.orderIds.includes(orderId)) return false;
  if (f.variantId && !lines.some((l) => l.variantId === f.variantId)) return false;
  const m = f.match;
  return !m || number.toLowerCase().includes(m.text.toLowerCase()) || m.orderIds.includes(orderId) || lines.some((l) => m.variantIds.includes(l.variantId));
}

export class FakeMasters implements MasterRepositoryPort {
  rows: Master[] = [];
  private n = 0;
  private dup(m: { kind: string; name: string; percent: number | null; warehouseId: string | null }, self?: string) {
    return this.rows.some(
      (r) =>
        r.id !== self &&
        r.kind === m.kind &&
        r.warehouseId === m.warehouseId &&
        (r.parentId ?? null) === ((m as { parentId?: string | null }).parentId ?? null) &&
        (m.kind === 'gst' ? r.percent === m.percent : r.name.toLowerCase() === m.name.toLowerCase()),
    );
  }
  async create(input: NewMaster): Promise<MasterWrite> {
    if (this.dup(input)) return { ok: false, reason: 'DUPLICATE' };
    const master: Master = { ...input, id: `m${++this.n}`, archived: false, updatedAt: new Date() };
    this.rows.push(master);
    return { ok: true, master };
  }
  async update(id: string, patch: MasterPatch): Promise<MasterWrite> {
    const i = this.rows.findIndex((r) => r.id === id);
    const cur = this.rows[i];
    if (!cur) return { ok: false, reason: 'NOT_FOUND' };
    const next = { ...cur, ...patch };
    if (this.dup(next, id)) return { ok: false, reason: 'DUPLICATE' };
    this.rows[i] = next;
    return { ok: true, master: next };
  }
  async find(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async findByName(kind: string, name: string) {
    return (
      this.rows.find((r) => r.kind === kind && !r.warehouseId && r.name.toLowerCase() === name.toLowerCase()) ?? null
    );
  }
  async list(f: { kind: string; includeArchived: boolean; warehouseId?: string | undefined }) {
    const items = this.rows.filter(
      (r) =>
        r.kind === f.kind &&
        (f.includeArchived || !r.archived) &&
        (!f.warehouseId || r.warehouseId === f.warehouseId),
    );
    return { items, total: items.length };
  }
  async seedDefaults() {}
}

export class FakeAudit implements AuditPublicContract {
  lines: AuditRecordInput[] = [];
  async record(input: AuditRecordInput) {
    this.lines.push(input);
  }
}

import type {
  Move,
  MoveInput,
  MoveOutcome,
  NewProduct,
  Product,
  ProductFilter,
  ProductPatch,
  ProductRepositoryPort,
  ProductWrite,
  QuantRow,
  StockEnginePort,
} from '../../domain/product.entity.js';

export class FakeProducts implements ProductRepositoryPort {
  rows: Product[] = [];
  private n = 0;
  private codeTaken(codes: string[], self?: string) {
    return codes.find((c) => this.rows.some((p) => p.id !== self && p.variants.some((v) => v.code === c)));
  }
  async create(input: NewProduct): Promise<ProductWrite> {
    const dup = this.codeTaken(input.variants.map((v) => v.code));
    if (dup) return { ok: false, reason: 'DUPLICATE_CODE', code: dup };
    const product: Product = {
      ...input,
      id: `p${++this.n}`,
      archived: false,
      updatedAt: new Date(),
      variants: input.variants.map((v, i) => ({ ...v, image: v.image ?? null, id: `p${this.n}v${i + 1}`, archived: v.archived ?? false })),
    };
    this.rows.push(product);
    return { ok: true, product };
  }
  async update(id: string, patch: ProductPatch): Promise<ProductWrite> {
    const cur = this.rows.find((p) => p.id === id);
    if (!cur) return { ok: false, reason: 'NOT_FOUND' };
    const { variants, ...rest } = patch;
    const dup = variants ? this.codeTaken(variants.map((v) => v.code), id) : undefined;
    if (dup) return { ok: false, reason: 'DUPLICATE_CODE', code: dup };
    Object.assign(cur, rest);
    if (variants) {
      for (const v of variants) {
        const e = v.id ? cur.variants.find((x) => x.id === v.id) : undefined;
        if (e) Object.assign(e, v);
        else cur.variants.push({ ...v, image: v.image ?? null, id: `${id}v${cur.variants.length + 1}`, archived: v.archived ?? false });
      }
    }
    return { ok: true, product: cur };
  }
  async find(id: string) {
    return this.rows.find((p) => p.id === id) ?? null;
  }
  async findByVariantIds(ids: string[]) {
    return this.rows.filter((p) => p.variants.some((v) => ids.includes(v.id)));
  }
  async findByIds(ids: string[]) {
    return this.rows.filter((p) => ids.includes(p.id));
  }
  async imageInUse(publicId: string) {
    return this.rows.some((p) => p.image?.publicId === publicId || p.variants.some((v) => v.image?.publicId === publicId));
  }
  async findByVariantId(variantId: string) {
    return this.rows.find((p) => p.variants.some((v) => v.id === variantId)) ?? null;
  }
  async list(f: ProductFilter) {
    const items = this.rows.filter(
      (p) =>
        (f.includeArchived || !p.archived) &&
        (!f.ids || f.ids.includes(p.id)) &&
        (!f.search || p.name.toLowerCase().includes(f.search.toLowerCase())),
    );
    return { items, total: items.length };
  }
  async searchVariants(search: string | undefined) {
    return this.rows.filter((p) => !p.archived && (!search || p.name.toLowerCase().includes(search.toLowerCase())));
  }
  async colors() {
    return [...new Set((await this.listLive()).flatMap((p) => p.variants.map((v) => v.color)).filter((c): c is string => !!c))].sort();
  }
  async ofUnit(unitId: string) {
    return (await this.listLive()).filter((p) => p.unitId === unitId);
  }
  async listLive() {
    return this.rows.filter((p) => !p.archived);
  }
}

export class FakeEngine implements StockEnginePort {
  quantRows: QuantRow[] = [];
  moves: Move[] = [];
  private seen = new Set<string>();
  private q(v: string, l: string): QuantRow {
    const found = this.quantRows.find((r) => r.variantId === v && r.locationId === l);
    if (found) return found;
    const row: QuantRow = { variantId: v, locationId: l, qty: 0, reserved: 0 };
    this.quantRows.push(row);
    return row;
  }
  async flows(ids: string[], from: Date, to: Date) {
    const out = new Map(ids.map((v) => [v, { in: 0, out: 0 }]));
    for (const m of this.moves) {
      const f = out.get(m.variantId);
      if (!f || m.at < from || m.at >= to) continue;
      if (!m.fromLocationId && m.toLocationId) f.in += m.qty;
      if (m.fromLocationId && !m.toLocationId) f.out += m.qty;
    }
    return out;
  }
  async levels(ids: string[]) {
    return new Map(
      ids.map((v) => {
        const rows = this.quantRows.filter((r) => r.variantId === v);
        return [v, { onHand: rows.reduce((n, r) => n + r.qty, 0), reserved: rows.reduce((n, r) => n + r.reserved, 0) }] as const;
      }),
    );
  }
  async onHand(ids: string[]) {
    return new Map([...(await this.levels(ids))].map(([k, v]) => [k, v.onHand]));
  }
  async quants(ids: string[]) {
    return this.quantRows.filter((r) => ids.includes(r.variantId) && r.qty > 0);
  }
  async quantsAt(locationId: string) {
    return this.quantRows.filter((r) => r.locationId === locationId && r.qty > 0);
  }
  async allQuants() {
    return this.quantRows.filter((r) => r.qty > 0);
  }
  async movesBetween(from: Date, to: Date) {
    return this.moves.filter((m) => m.at >= from && m.at < to);
  }
  async usage(ids: string[], locationIds: string[] | null) {
    const here = (l: string | null) => l !== null && (!locationIds || locationIds.includes(l));
    return new Map(
      ids.map((v) => {
        const mine = this.moves.filter((m) => m.variantId === v);
        const used = mine.filter((m) => (m.type === 'DELIVERY' || m.type === 'MANUAL_OUT') && here(m.fromLocationId));
        const arrived = mine.filter((m) => here(m.toLocationId) && (locationIds !== null || m.fromLocationId === null));
        const times = (rows: Move[]) => rows.map((m) => m.at.getTime());
        return [
          v,
          {
            lastUsed: used.length ? new Date(Math.max(...times(used))) : null,
            firstIn: arrived.length ? new Date(Math.min(...times(arrived))) : null,
          },
        ] as const;
      }),
    );
  }
  async reserve(variantId: string, quantity: number) {
    const got: { locationId: string; quantity: number }[] = [];
    let left = quantity;
    for (const r of this.quantRows.filter((x) => x.variantId === variantId).sort((a, b) => b.qty - b.reserved - (a.qty - a.reserved))) {
      const take = Math.min(left, r.qty - r.reserved);
      if (take <= 0) continue;
      r.reserved += take;
      left -= take;
      got.push({ locationId: r.locationId, quantity: take });
    }
    return got;
  }
  async release(variantId: string, locationId: string, quantity: number) {
    const r = this.q(variantId, locationId);
    r.reserved = Math.max(0, r.reserved - quantity);
  }
  private log(i: MoveInput): Move {
    const move: Move = {
      id: `m${this.moves.length + 1}`,
      productId: i.productId,
      variantId: i.variantId,
      type: i.type,
      qty: i.qty,
      fromLocationId: i.fromLocationId,
      toLocationId: i.toLocationId,
      balanceAfter: this.quantRows.filter((r) => r.variantId === i.variantId).reduce((n, r) => n + r.qty, 0),
      note: i.note,
      byId: i.byId,
      at: i.at,
    };
    this.moves.push(move);
    return move;
  }
  async applyMove(i: MoveInput): Promise<MoveOutcome> {
    const last = this.moves[this.moves.length - 1];
    if (i.requestId && this.seen.has(i.requestId) && last) return { ok: true, move: last };
    if (i.fromLocationId) {
      const from = this.q(i.variantId, i.fromLocationId);
      const free = i.fromReserved ? from.qty : from.qty - from.reserved;
      if (free < i.qty || (i.fromReserved && from.reserved < i.qty)) return { ok: false, reason: 'INSUFFICIENT', available: Math.max(0, free) };
      from.qty -= i.qty;
      if (i.fromReserved) from.reserved -= i.qty;
    }
    if (i.toLocationId) this.q(i.variantId, i.toLocationId).qty += i.qty;
    if (i.requestId) this.seen.add(i.requestId);
    return { ok: true, move: this.log(i) };
  }
  async count(i: Parameters<StockEnginePort['count']>[0]) {
    const row = this.q(i.variantId, i.locationId);
    if (row.reserved > i.counted) return { ok: false as const, reason: 'RESERVED' as const };
    const delta = i.counted - row.qty;
    row.qty = i.counted;
    if (delta === 0) return { ok: true as const, move: null };
    return {
      ok: true as const,
      move: this.log({
        ...i,
        type: 'COUNT',
        qty: Math.abs(delta),
        fromLocationId: delta < 0 ? i.locationId : null,
        toLocationId: delta > 0 ? i.locationId : null,
      }),
    };
  }
  async listMoves(productId: string, _page?: unknown, opts: { totalOnly?: boolean } = {}) {
    const items = this.moves.filter((m) => m.productId === productId && !(opts.totalOnly && m.type === 'TRANSFER')).reverse();
    return { items, total: items.length };
  }
}

import type {
  NewPo,
  NewReceipt,
  PoPatch,
  PurchaseOrder,
  PurchaseRepositoryPort,
  Receipt,
} from '../../domain/purchase.entity.js';

export class FakePurchase implements PurchaseRepositoryPort {
  async incomingByVariant(ids: string[], drafts: boolean) {
    const out = new Map<string, number>();
    const add = (v: string, n: number) => ids.includes(v) && out.set(v, (out.get(v) ?? 0) + n);
    for (const r of this.receipts) if (r.status === 'READY') for (const l of r.lines) add(l.variantId, l.expected);
    if (drafts) for (const o of this.orders) if (o.status === 'QUOTATION') for (const l of o.lines) add(l.variantId, l.quantity);
    return out;
  }
  orders: PurchaseOrder[] = [];
  receipts: Receipt[] = [];
  private seq = new Map<string, number>();
  private n = 0;
  async nextNumber(prefix: string, year: number) {
    const k = `${prefix}/${year}`;
    const v = (this.seq.get(k) ?? 0) + 1;
    this.seq.set(k, v);
    return `${k}/${String(v).padStart(4, '0')}`;
  }
  async createPo(input: NewPo) {
    const po: PurchaseOrder = {
      ...input,
      charges: input.charges ?? [],
      salesOrderId: input.salesOrderId ?? null,
      source: input.source ?? 'MANUAL',
      customer: input.customer ?? null,
      projectId: input.projectId ?? null,
      id: `po${++this.n}`,
      status: 'QUOTATION',
      confirmedAt: null,
      createdAt: new Date(),
      lines: input.lines.map((l, i) => ({ ...l, id: `po${this.n}l${i}`, receivedQuantity: 0 })),
    };
    this.orders.push(po);
    return po;
  }
  async findPo(id: string) {
    return this.orders.find((o) => o.id === id) ?? null;
  }
  async updateQuotation(id: string, patch: PoPatch) {
    const po = this.orders.find((o) => o.id === id && o.status === 'QUOTATION');
    if (!po) return null;
    const { lines, ...rest } = patch;
    Object.assign(po, rest);
    if (lines) po.lines = lines.map((l, i) => ({ ...l, id: `${id}l${i}`, receivedQuantity: 0 }));
    return po;
  }
  async confirmQuotation(id: string, at: Date) {
    const po = this.orders.find((o) => o.id === id && o.status === 'QUOTATION');
    if (!po) return null;
    po.status = 'CONFIRMED';
    po.confirmedAt = at;
    return po;
  }
  async setPoStatus(id: string, status: PurchaseOrder['status']) {
    const po = this.orders.find((o) => o.id === id);
    if (po) po.status = status;
  }
  async addReceived(poId: string, variantId: string, q: number) {
    const l = this.orders.find((o) => o.id === poId)?.lines.find((x) => x.variantId === variantId);
    if (l) l.receivedQuantity += q;
  }
  async takeBackReceived(poId: string, variantId: string, q: number) {
    const l = this.orders.find((o) => o.id === poId)?.lines.find((x) => x.variantId === variantId);
    if (l) l.receivedQuantity -= Math.min(q, l.receivedQuantity);
  }
  async receivedOrders() {
    return this.orders.filter((o) => o.lines.some((l) => l.receivedQuantity > 0));
  }
  async listPo() {
    return { items: this.orders, total: this.orders.length };
  }
  async createReceipt(input: NewReceipt) {
    const r: Receipt = {
      id: `r${this.receipts.length + 1}`,
      number: input.number,
      poId: input.poId,
      status: 'READY',
      locationId: null,
      doneAt: null,
      doneById: null,
      createdAt: new Date(),
      lines: input.lines.map((l, i) => ({ ...l, id: `r${this.receipts.length + 1}l${i}`, received: 0 })),
    };
    this.receipts.push(r);
    return r;
  }
  async findReceipt(id: string) {
    return this.receipts.find((r) => r.id === id) ?? null;
  }
  async receiptsOfPo(poId: string) {
    return this.receipts.filter((r) => r.poId === poId);
  }
  async orderRefs() {
    return this.orders.map((o) => ({ id: o.id, number: o.number, partyId: o.vendorId, partyName: null, projectId: o.projectId }));
  }
  async receiptIndex() {
    return this.receipts.map((r) => ({ orderId: r.poId, variantIds: r.lines.map((l) => l.variantId) }));
  }
  async listReceipts(f: Parameters<PurchaseRepositoryPort['listReceipts']>[0] = {}) {
    const items = this.receipts.filter((r) => (!f.status || r.status === f.status) && fakeMatches(f, r.poId, r.number, r.lines));
    return { items, total: items.length };
  }
  async claimReceipt(id: string, done: Parameters<PurchaseRepositoryPort['claimReceipt']>[1]) {
    const r = this.receipts.find((x) => x.id === id && x.status === 'READY');
    if (!r) return null;
    r.status = 'DONE';
    r.locationId = done.locationId;
    r.doneById = done.doneById;
    r.doneAt = done.at;
    for (const l of r.lines) l.received = done.received.find((x) => x.lineId === l.id)?.quantity ?? 0;
    return r;
  }
  async cancelReceipt(id: string) {
    const r = this.receipts.find((x) => x.id === id && x.status === 'READY');
    if (!r) return null;
    r.status = 'CANCELLED';
    return r;
  }
}

import type {
  Delivery,
  NewDelivery,
  NewSo,
  Reservation,
  SalesOrder,
  SalesRepositoryPort,
  SoPatch,
} from '../../domain/sales.entity.js';

export class FakeSales implements SalesRepositoryPort {
  async outgoingByVariant(ids: string[], drafts: boolean) {
    const out = new Map<string, number>();
    const add = (v: string, n: number) => ids.includes(v) && out.set(v, (out.get(v) ?? 0) + n);
    for (const d of this.deliveries) if (d.status === 'READY') for (const l of d.lines) add(l.variantId, l.expected);
    if (drafts) for (const o of this.orders) if (o.status === 'QUOTATION') for (const l of o.lines) add(l.variantId, l.quantity);
    return out;
  }
  orders: SalesOrder[] = [];
  deliveries: Delivery[] = [];
  private seq = new Map<string, number>();
  private n = 0;
  async nextNumber(prefix: string, year: number) {
    const k = `${prefix}/${year}`;
    const v = (this.seq.get(k) ?? 0) + 1;
    this.seq.set(k, v);
    return `${k}/${String(v).padStart(4, '0')}`;
  }
  async createSo(i: NewSo) {
    const so: SalesOrder = {
      id: `so${(this.n += 1)}`,
      number: i.number,
      charges: i.charges ?? [],
      customer: i.customer,
      projectId: i.projectId,
      source: i.source ?? 'MANUAL',
      status: 'QUOTATION',
      deliveryDate: i.deliveryDate,
      note: i.note,
      lines: i.lines.map((l, k) => ({ id: `sl${this.n}-${k}`, deliveredQuantity: 0, ...l })),
      createdById: i.createdById,
      createdAt: new Date('2026-12-19T10:00:00Z'),
      confirmedAt: null,
    };
    this.orders.push(so);
    return so;
  }
  async findSo(id: string) {
    return this.orders.find((o) => o.id === id) ?? null;
  }
  async updateQuotation(id: string, patch: SoPatch) {
    const o = await this.findSo(id);
    if (!o || o.status !== 'QUOTATION') return null;
    const { lines, ...rest } = patch;
    Object.assign(o, rest);
    if (lines) o.lines = lines.map((l, k) => ({ id: `sl${id}-${k}x`, deliveredQuantity: 0, ...l }));
    return o;
  }
  async hasOpenCutLines(variantIds: string[]) {
    return this.orders.some((o) => ['QUOTATION', 'CONFIRMED', 'PARTLY_DELIVERED'].includes(o.status) && o.lines.some((l) => !!l.cutLength && variantIds.includes(l.variantId)));
  }
  async confirmQuotation(id: string, at: Date) {
    const o = await this.findSo(id);
    if (!o || o.status !== 'QUOTATION') return null;
    o.status = 'CONFIRMED';
    o.confirmedAt = at;
    return o;
  }
  async takeBackDelivered(soId: string, variantId: string, q: number) {
    const l = this.orders.find((o) => o.id === soId)?.lines.find((x) => x.variantId === variantId);
    if (l) l.deliveredQuantity -= Math.min(q, l.deliveredQuantity);
  }
  async deliveredOrders() {
    return this.orders.filter((o) => o.lines.some((l) => l.deliveredQuantity > 0));
  }
  async setSoStatus(id: string, status: SalesOrder['status']) {
    const o = await this.findSo(id);
    if (o) o.status = status;
  }
  async addDelivered(soId: string, variantId: string, quantity: number, cutLength: number | null = null, cutWidth: number | null = null) {
    let left = quantity;
    for (const l of (await this.findSo(soId))?.lines.filter((x) => x.variantId === variantId && (x.cutLength ?? null) === cutLength && (x.cutWidth ?? null) === cutWidth) ?? []) {
      const put = Math.min(Math.max(0, l.quantity - l.deliveredQuantity), left);
      l.deliveredQuantity += put;
      left -= put;
    }
  }
  async listSo() {
    return { items: [...this.orders].reverse(), total: this.orders.length };
  }
  async createDelivery(i: NewDelivery) {
    const d: Delivery = {
      id: `dl${(this.n += 1)}`,
      number: i.number,
      soId: i.soId,
      status: 'READY',
      lines: i.lines.map((l, k) => ({ id: `dll${this.n}-${k}`, reservations: [], delivered: 0, ...l })),
      doneAt: null,
      doneById: null,
      createdAt: new Date(`2026-12-19T10:00:${String(this.n).padStart(2, '0')}Z`),
    };
    this.deliveries.push(d);
    return d;
  }
  async findDelivery(id: string) {
    return this.deliveries.find((d) => d.id === id) ?? null;
  }
  async deliveriesOfSo(soId: string) {
    return this.deliveries.filter((d) => d.soId === soId);
  }
  async soProjects() {
    return this.orders.flatMap((o) => (o.projectId ? [{ id: o.id, projectId: o.projectId }] : []));
  }
  async orderRefs() {
    return this.orders.map((o) => ({ id: o.id, number: o.number, partyId: o.customer.id, partyName: o.customer.name, projectId: o.projectId }));
  }
  async deliveryIndex() {
    return this.deliveries.map((d) => ({ orderId: d.soId, variantIds: d.lines.map((l) => l.variantId) }));
  }
  async listDeliveries(f: Parameters<SalesRepositoryPort['listDeliveries']>[0]) {
    const items = this.deliveries.filter((d) => (!f.status || d.status === f.status) && !f.excludeSoIds?.includes(d.soId) && fakeMatches(f, d.soId, d.number, d.lines));
    return { items, total: items.length };
  }
  async readyDeliveriesFor(ids: string[]) {
    return this.deliveries.filter((d) => d.status === 'READY' && d.lines.some((l) => ids.includes(l.variantId)));
  }
  async addReservations(deliveryId: string, lineId: string, rs: Reservation[]) {
    const d = await this.findDelivery(deliveryId);
    if (!d || d.status !== 'READY') return false;
    d.lines.find((l) => l.id === lineId)?.reservations.push(...rs);
    return true;
  }
  async claimDelivery(id: string, done: { doneById: string; at: Date; delivered: { lineId: string; quantity: number }[]; early?: Delivery['early'] }) {
    const d = await this.findDelivery(id);
    if (!d || d.status !== 'READY') return null;
    const before: Delivery = structuredClone(d);
    d.status = 'DONE';
    d.doneAt = done.at;
    d.doneById = done.doneById;
    d.early = done.early ?? null;
    for (const l of d.lines) l.delivered = done.delivered.find((x) => x.lineId === l.id)?.quantity ?? 0;
    return { before, after: d };
  }
  async trimExpected(deliveryId: string, lineId: string, by: number) {
    const d = await this.findDelivery(deliveryId);
    const l = d?.lines.find((x) => x.id === lineId);
    if (!d || d.status !== 'READY' || !l) return null;
    l.expected = Math.max(0, l.expected - by);
    let extra = l.reservations.reduce((n, r) => n + r.quantity, 0) - l.expected;
    const freed: Reservation[] = [];
    const kept: Reservation[] = [];
    for (const r of [...l.reservations].reverse()) {
      const give = Math.min(extra, r.quantity);
      if (give > 0) freed.push({ locationId: r.locationId, quantity: give });
      extra -= give;
      if (r.quantity - give > 0) kept.unshift({ locationId: r.locationId, quantity: r.quantity - give });
    }
    l.reservations = kept;
    return freed;
  }
  async cancelDelivery(id: string) {
    const d = await this.findDelivery(id);
    if (!d || d.status !== 'READY') return null;
    const was: Delivery = structuredClone(d);
    d.status = 'CANCELLED';
    return was;
  }
}

import type { NewTransfer, Transfer, TransferRepositoryPort } from '../../domain/transfer.entity.js';

export class FakeTransfers implements TransferRepositoryPort {
  items: Transfer[] = [];
  private n = 0;
  async nextNumber(prefix: string, year: number) {
    return `${prefix}/${year}/${String((this.n += 1)).padStart(4, '0')}`;
  }
  async create(input: NewTransfer) {
    const t: Transfer = { id: `t${this.n}`, ...input };
    this.items.push(t);
    return t;
  }
  async list() {
    return { items: [...this.items].reverse(), total: this.items.length };
  }
}

import type { NewStockReturn, ReturnRepositoryPort, StockReturn } from '../../domain/return.entity.js';

export class FakeReturns implements ReturnRepositoryPort {
  async withDamage(from?: Date, to?: Date) {
    const all = await this.all('CUSTOMER');
    return all.filter((r) => r.status === 'DONE' && r.lines.some((l) => l.damaged > 0) && (!from || r.at >= from) && (!to || r.at < to));
  }

  rows: StockReturn[] = [];
  private locks = new Set<string>();
  async lock(key: string) {
    if (this.locks.has(key)) return false;
    this.locks.add(key);
    return true;
  }
  async unlock(key: string) {
    this.locks.delete(key);
  }
  async create(input: NewStockReturn) {
    const r: StockReturn = { ...input, id: `ret${this.rows.length + 1}`, status: 'DONE', replacementId: null, replacementNumber: null, cancelledById: null, cancelledAt: null };
    this.rows.push(r);
    return r;
  }
  async find(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }
  async findByRequest(requestId: string) {
    return this.rows.find((r) => r.requestId === requestId) ?? null;
  }
  async ofOrder(kind: StockReturn['kind'], orderId: string) {
    return this.rows.filter((r) => r.kind === kind && r.orderId === orderId && r.status === 'DONE');
  }
  async setReplacement(id: string, replacement: { id: string; number: string }) {
    const r = this.rows.find((x) => x.id === id);
    if (r) Object.assign(r, { replacementId: replacement.id, replacementNumber: replacement.number });
  }
  async claimCancel(id: string, byId: string, at: Date) {
    const r = this.rows.find((x) => x.id === id && x.status === 'DONE');
    if (!r) return null;
    Object.assign(r, { status: 'CANCELLED', cancelledById: byId, cancelledAt: at });
    return r;
  }
  async undoCancel(id: string) {
    const r = this.rows.find((x) => x.id === id);
    if (r) Object.assign(r, { status: 'DONE', cancelledById: null, cancelledAt: null });
  }
  async list() {
    return { items: this.rows, total: this.rows.length };
  }
  async all(kind: StockReturn['kind']) {
    return this.rows.filter((r) => r.kind === kind);
  }
}

import type { CutPiece, CutPieceFilter, CutPieceRepositoryPort, NewCutPiece } from '../../domain/cutPiece.entity.js';

export class FakeCutPieces implements CutPieceRepositoryPort {
  rows: CutPiece[] = [];
  private locks = new Set<string>();
  async lock(key: string) {
    if (this.locks.has(key)) return false;
    this.locks.add(key);
    return true;
  }
  async unlock(key: string) {
    this.locks.delete(key);
  }
  async createMany(pieces: NewCutPiece[]) {
    return pieces.map((p) => {
      const n = this.rows.length + 1;
      const row: CutPiece = { ...p, id: `cp${n}`, code: `CP-${String(n).padStart(4, '0')}`, length: p.originalLength, width: p.originalWidth ?? null, status: 'AVAILABLE' };
      this.rows.push(row);
      return { ...row };
    });
  }
  async find(id: string) {
    const r = this.rows.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async list(f: CutPieceFilter) {
    const items = this.rows.filter(
      (r) => (!f.status || r.status === f.status) && (!f.variantId || r.variantId === f.variantId) && (!f.minLength || r.length >= f.minLength),
    );
    return { items, total: items.length };
  }
  async ofOrder(orderId: string) {
    return this.rows.filter((r) => r.orderId === orderId).map((r) => ({ ...r }));
  }
  async availableFor(variantIds: string[], min: number) {
    return this.rows.filter((r) => variantIds.includes(r.variantId) && r.status === 'AVAILABLE' && r.length >= min && (r.width == null || r.width >= min)).map((r) => ({ ...r }));
  }
  async hold(id: string, expectedLength: number, lineId: string, cuts: number) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || r.status !== 'AVAILABLE' || r.length !== expectedLength) return false;
    Object.assign(r, { status: 'RESERVED', holdLineId: lineId, holdCuts: cuts });
    return true;
  }
  async heldBy(lineIds: string[]) {
    return this.rows.filter((r) => r.status === 'RESERVED' && lineIds.includes(r.holdLineId ?? '')).map((r) => ({ ...r }));
  }
  async settle(id: string, patch: Parameters<CutPieceRepositoryPort['settle']>[1]) {
    const r = this.rows.find((x) => x.id === id && x.status === 'RESERVED');
    if (r) Object.assign(r, patch, { holdLineId: null, holdCuts: 0 });
  }

  async damagedBetween(from?: Date, to?: Date) {
    return this.rows.filter((r) => r.status === 'SCRAPPED' && r.damaged && (!from || r.damaged.at >= from) && (!to || r.damaged.at < to));
  }
  async restoreDamaged(id: string, history: NonNullable<CutPiece['history']>) {
    const r = this.rows.find((x) => x.id === id && x.status === 'SCRAPPED' && x.damaged);
    if (!r) return null;
    Object.assign(r, { status: 'AVAILABLE', damaged: null, history });
    return { ...r };
  }

  async change(id: string, expectedLength: number, patch: Parameters<CutPieceRepositoryPort['change']>[2]) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || r.status !== 'AVAILABLE' || r.length !== expectedLength) return null;
    Object.assign(r, patch);
    return { ...r };
  }
}
