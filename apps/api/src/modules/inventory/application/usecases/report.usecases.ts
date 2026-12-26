import { type StockReportDto, type StockReportMovement, type StockReportRowDto, type StockReportSort, variantBits, formatDims } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import { monthOf, type RegisterRow } from '../../domain/register.js';
import type { PurchaseRepositoryPort } from '../../domain/purchase.entity.js';
import { MAX_REPORT_DAYS } from '@vastu/contracts';
import type { SalesRepositoryPort } from '../../domain/sales.entity.js';
import type { ProductService } from './products.usecases.js';

/** The company works in India: a day starts at midnight there, whatever the server clock says. */
const IST = '+05:30';
const DAY = 86_400_000;

export interface ReportInput {
  from?: string | undefined;
  to?: string | undefined;
  includeDrafts: boolean;
  productId?: string | undefined;
  categoryId?: string | undefined;
  search?: string | undefined;
  sort?: StockReportSort | undefined;
  movement?: StockReportMovement | undefined;
  page: number;
  pageSize: number;
}

const istDay = (d: Date): string => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
const start = (day: string): Date => new Date(`${day}T00:00:00${IST}`);
const addDays = (day: string, n: number): string => istDay(new Date(start(day).getTime() + n * DAY + 3_600_000));

/** [from, to) and a label: one day when only `from` (or nothing, meaning today) is given, else the days from `from` to `to`, both included. */
export function rangeOf(i: Pick<ReportInput, 'from' | 'to'>, now: Date): { from: Date; to: Date; label: string } {
  const first = i.from ?? i.to ?? istDay(now);
  const last = i.to ?? first;
  const fmt = (d: string) => new Date(start(d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  if (last < first) throw AppError.badRequest('The end date is before the start date.');
  if (Math.round((start(last).getTime() - start(first).getTime()) / DAY) + 1 > MAX_REPORT_DAYS)
    throw AppError.badRequest('Pick a range of at most a year.');
  return { from: start(first), to: start(addDays(last, 1)), label: first === last ? fmt(first) : `${fmt(first)} – ${fmt(last)}` };
}

export interface ReportDeps {
  products: ProductService;
  engine: StockEnginePort;
  masters: MasterRepositoryPort;
  purchase: PurchaseRepositoryPort;
  sales: SalesRepositoryPort;
  now: () => Date;
  /** What was marked damaged per variant in [from, to). */
  damaged?: ((from: Date, to: Date) => Promise<Map<string, { units: number; pieces: number }>>) | undefined;
}

export class ReportService {
  constructor(private readonly d: ReportDeps) {}

  async run(i: ReportInput): Promise<StockReportDto> {
    const now = this.d.now();
    const range = rangeOf(i, now);
    // Sorting or filtering by movement needs every row's figures before the page can be cut.
    const byMovement = (i.sort !== undefined && i.sort !== 'name') || (i.movement !== undefined && i.movement !== 'all');
    const filter = { search: i.search, categoryId: i.categoryId, includeArchived: false, lowOnly: false };
    const { items, total } = i.productId
      ? { items: [await this.d.products.get(i.productId)], total: 1 }
      : byMovement
        ? await this.everyProduct(filter)
        : await this.d.products.list({ ...filter, page: i.page, pageSize: i.pageSize, sortOrder: 'asc' });
    const variants = items.flatMap((p) => p.variants.filter((v) => !v.archived).map((v) => ({ p, v })));
    const ids = variants.map((x) => x.v.id);
    const [levels, flows, after, incoming, outgoing, damaged] = await Promise.all([
      this.d.engine.levels(ids),
      this.d.engine.flows(ids, range.from, range.to),
      // Moves after the period have to be taken back out to know the closing balance.
      this.d.engine.flows(ids, range.to, new Date(Math.max(now.getTime(), range.to.getTime()) + 1)),
      this.d.purchase.incomingByVariant(ids, i.includeDrafts),
      this.d.sales.outgoingByVariant(ids, i.includeDrafts),
      this.d.damaged?.(range.from, range.to) ?? new Map<string, { units: number; pieces: number }>(),
    ]);
    const rows: StockReportRowDto[] = variants.map(({ p, v }) => {
      const lv = levels.get(v.id) ?? { onHand: 0, reserved: 0 };
      const f = flows.get(v.id) ?? { in: 0, out: 0 };
      const a = after.get(v.id) ?? { in: 0, out: 0 };
      const closing = lv.onHand - (a.in - a.out);
      const inc = incoming.get(v.id) ?? 0;
      const outg = outgoing.get(v.id) ?? 0;
      return {
        productId: p.id,
        variantId: v.id,
        code: v.code,
        label: [p.name, ...variantBits(v)].join(' · '),
        unit: p.unitShort,
        minLevel: p.minLevel,
        opening: closing - f.in + f.out,
        in: f.in,
        out: f.out,
        damaged: damaged.get(v.id)?.units ?? 0,
        damagedPieces: damaged.get(v.id)?.pieces ?? 0,
        closing,
        onHand: lv.onHand,
        reserved: lv.reserved,
        free: lv.onHand - lv.reserved,
        incoming: inc,
        outgoing: outg,
        forecast: lv.onHand + inc - outg,
        // A minimum level belongs to the whole product, so it only drives the suggestion when there is one variant.
        suggestedOrder: Math.max(0, (p.variants.filter((x) => !x.archived).length === 1 ? p.minLevel : 0) + outg - lv.onHand - inc),
      };
    });
    let shown = rows;
    let count = total;
    if (byMovement) {
      if (i.movement === 'damaged') shown = shown.filter((r) => r.damaged > 0 || r.damagedPieces > 0);
      if (i.movement === 'onlyIn') shown = shown.filter((r) => r.in > 0 && r.out === 0);
      if (i.movement === 'onlyOut') shown = shown.filter((r) => r.out > 0 && r.in === 0);
      if (i.sort === 'mostOut') shown = [...shown].sort((a, b) => b.out - a.out);
      if (i.sort === 'mostIn') shown = [...shown].sort((a, b) => b.in - a.in);
      count = shown.length;
      shown = shown.slice((i.page - 1) * i.pageSize, i.page * i.pageSize);
    }
    return {
      range: { from: range.from.toISOString(), to: new Date(range.to.getTime() - 1).toISOString(), label: range.label },
      includeDrafts: i.includeDrafts,
      items: shown,
      page: i.page,
      pageSize: i.pageSize,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / i.pageSize)),
    };
  }

  private async everyProduct(filter: { search?: string | undefined; categoryId?: string | undefined; includeArchived: boolean; lowOnly: boolean }) {
    const items = [];
    for (let page = 1, total = 1; items.length < total; page++) {
      const found = await this.d.products.list({ ...filter, page, pageSize: 100, sortOrder: 'asc' });
      if (found.items.length === 0) break;
      items.push(...found.items);
      total = found.total;
    }
    return { items, total: items.length };
  }

  /** Every variant's opening, daily less and added, for one month. */
  async register(month: string): Promise<{ month: string; label: string; rows: RegisterRow[] }> {
    const now = this.d.now();
    if (month > istDay(now).slice(0, 7)) throw AppError.badRequest('That month has not started yet.');
    const [year, m] = month.split('-').map(Number) as [number, number];
    const from = start(`${month}-01`);
    const end = start(`${m === 12 ? year + 1 : year}-${String((m % 12) + 1).padStart(2, '0')}-01`);

    const { items: products } = await this.everyProduct({ includeArchived: true, lowOnly: false });
    const ids = products.flatMap((p) => p.variants.map((v) => v.id));
    const [levels, quants, moves] = await Promise.all([
      this.d.engine.levels(ids),
      this.d.engine.quants(ids),
      this.d.engine.movesBetween(from, new Date(Math.max(now.getTime(), end.getTime()) + 1)),
    ]);
    const racks = new Map<string, string>();
    for (const id of new Set(quants.map((q) => q.locationId))) racks.set(id, (await this.d.masters.find(id))?.name ?? '');
    const movesOf = new Map<string, typeof moves>();
    for (const mv of moves) {
      const list = movesOf.get(mv.variantId);
      if (list) list.push(mv);
      else movesOf.set(mv.variantId, [mv]);
    }

    const rows: RegisterRow[] = [];
    for (const p of products) {
      for (const v of p.variants) {
        const onHand = levels.get(v.id)?.onHand ?? 0;
        const mine = movesOf.get(v.id) ?? [];
        const counted = monthOf(onHand, mine, end);
        // Something archived only appears if it held stock or moved.
        const idle = counted.opening === 0 && counted.less.every((n) => !n) && counted.add.every((n) => !n);
        if ((p.archived || v.archived) && idle) continue;
        rows.push({
          item: p.name,
          brand: v.brandName ?? '',
          article: v.code,
          color: v.color ?? '',
          size: v.size ?? formatDims(v.length, v.width, v.thickness) ?? v.dimension ?? '',
          unit: p.unitShort ?? '',
          location: quants.filter((q) => q.variantId === v.id).map((q) => racks.get(q.locationId) ?? '').filter(Boolean).sort().join('/'),
          ...counted,
        });
      }
    }
    const label = from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
    return { month, label, rows };
  }
}
