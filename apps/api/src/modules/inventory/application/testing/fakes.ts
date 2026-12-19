import type { AuditPublicContract, AuditRecordInput } from '@/modules/audit/audit.public.js';
import type {
  Master,
  MasterPatch,
  MasterRepositoryPort,
  MasterWrite,
  NewMaster,
} from '../../domain/master.entity.js';

export class FakeMasters implements MasterRepositoryPort {
  rows: Master[] = [];
  private n = 0;
  private dup(m: { kind: string; name: string; percent: number | null; warehouseId: string | null }, self?: string) {
    return this.rows.some(
      (r) =>
        r.id !== self &&
        r.kind === m.kind &&
        r.warehouseId === m.warehouseId &&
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
  async findByIds(ids: string[]) {
    return this.rows.filter((p) => ids.includes(p.id));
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
  async listLive() {
    return this.rows.filter((p) => !p.archived);
  }
}

export class FakeEngine implements StockEnginePort {
  quantRows: QuantRow[] = [];
  moves: Move[] = [];
  private seen = new Set<string>();
  private q(v: string, l: string) {
    let row = this.quantRows.find((r) => r.variantId === v && r.locationId === l);
    if (!row) this.quantRows.push((row = { variantId: v, locationId: l, qty: 0 }));
    return row;
  }
  async onHand(ids: string[]) {
    return new Map(ids.map((v) => [v, this.quantRows.filter((r) => r.variantId === v).reduce((n, r) => n + r.qty, 0)]));
  }
  async quants(ids: string[]) {
    return this.quantRows.filter((r) => ids.includes(r.variantId) && r.qty > 0);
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
    if (i.requestId && this.seen.has(i.requestId)) return { ok: true, move: this.moves[this.moves.length - 1]! };
    if (i.fromLocationId) {
      const from = this.q(i.variantId, i.fromLocationId);
      if (from.qty < i.qty) return { ok: false, reason: 'INSUFFICIENT', available: from.qty };
      from.qty -= i.qty;
    }
    if (i.toLocationId) this.q(i.variantId, i.toLocationId).qty += i.qty;
    if (i.requestId) this.seen.add(i.requestId);
    return { ok: true, move: this.log(i) };
  }
  async count(i: Parameters<StockEnginePort['count']>[0]) {
    const row = this.q(i.variantId, i.locationId);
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
  async listMoves(productId: string) {
    const items = this.moves.filter((m) => m.productId === productId).reverse();
    return { items, total: items.length };
  }
}
