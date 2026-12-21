import type { StockReportDto, StockReportRowDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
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
  purchase: PurchaseRepositoryPort;
  sales: SalesRepositoryPort;
  now: () => Date;
}

export class ReportService {
  constructor(private readonly d: ReportDeps) {}

  async run(i: ReportInput): Promise<StockReportDto> {
    const now = this.d.now();
    const range = rangeOf(i, now);
    const { items, total } = i.productId
      ? { items: [await this.d.products.get(i.productId)], total: 1 }
      : await this.d.products.list({
          search: i.search,
          categoryId: i.categoryId,
          includeArchived: false,
          lowOnly: false,
          page: i.page,
          pageSize: i.pageSize,
          sortOrder: 'asc',
        });
    const variants = items.flatMap((p) => p.variants.filter((v) => !v.archived).map((v) => ({ p, v })));
    const ids = variants.map((x) => x.v.id);
    const [levels, flows, after, incoming, outgoing] = await Promise.all([
      this.d.engine.levels(ids),
      this.d.engine.flows(ids, range.from, range.to),
      // Moves after the period have to be taken back out to know the closing balance.
      this.d.engine.flows(ids, range.to, new Date(Math.max(now.getTime(), range.to.getTime()) + 1)),
      this.d.purchase.incomingByVariant(ids, i.includeDrafts),
      this.d.sales.outgoingByVariant(ids, i.includeDrafts),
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
        label: [p.name, ...[v.brandName, v.size, v.color, v.dimension].filter(Boolean)].join(' · '),
        unit: p.unitShort,
        minLevel: p.minLevel,
        opening: closing - f.in + f.out,
        in: f.in,
        out: f.out,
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
    return {
      range: { from: range.from.toISOString(), to: new Date(range.to.getTime() - 1).toISOString(), label: range.label },
      includeDrafts: i.includeDrafts,
      items: rows,
      page: i.page,
      pageSize: i.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / i.pageSize)),
    };
  }
}
