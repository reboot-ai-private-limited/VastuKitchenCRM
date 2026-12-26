import { AGE_BUCKETS, inventoryLevelOf, type ProductDto, type RackBoardDto, type RackItemDto, type StockAnalyticsDto, variantBits } from '@vastu/contracts';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { Move, ProductRepositoryPort, QuantRow, StockEnginePort } from '../../domain/product.entity.js';
import { locationPath } from './masters.usecases.js';
import type { ProductService } from './products.usecases.js';

const DAY = 86_400_000;
const IST_MS = 330 * 60_000;
/** Older than this and still on the shelf counts as old stock. */
const OLD_DAYS = 90;
const ALL = { page: 1, pageSize: 1000 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface InsightsDeps {
  products: ProductService;
  repo: ProductRepositoryPort;
  masters: MasterRepositoryPort;
  engine: StockEnginePort;
  now: () => Date;
}

export interface AnalyticsInput {
  warehouseId?: string | undefined;
  categoryId?: string | undefined;
  days: number;
  /** May this person see rupees? */
  money: boolean;
}

interface Item {
  product: ProductDto;
  variantId: string;
  code: string;
  label: string;
  cost: number | null;
}

const rupees = (n: number): number => Math.round(n * 100) / 100;
/** The India calendar day of a moment, as days since 1970. */
const dayNumber = (d: Date): number => Math.floor((d.getTime() + IST_MS) / DAY);
const dateOfDay = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);

function itemsOf(products: ProductDto[]): Map<string, Item> {
  const out = new Map<string, Item>();
  for (const product of products) {
    for (const v of product.variants) {
      const bits = variantBits(v);
      out.set(v.id, {
        product,
        variantId: v.id,
        code: v.code,
        label: [product.name, ...bits].join(' · '),
        cost: perPiece(v.costPrice ?? product.costPrice, v.packSize),
      });
    }
  }
  return out;
}

const ref = (i: Item) => ({ productId: i.product.id, variantId: i.variantId, code: i.code, label: i.label });

const perPiece = (price: number | null, packSize: number | null) => (price === null ? null : price / (packSize ?? 1));

export class InsightsService {
  constructor(private readonly d: InsightsDeps) {}

  private async places() {
    const [warehouses, locations] = await Promise.all([
      this.d.masters.list({ kind: 'warehouse', includeArchived: true }, ALL),
      this.d.masters.list({ kind: 'location', includeArchived: true }, ALL),
    ]);
    return { warehouses: warehouses.items, locations: locations.items };
  }

  /** Products that are live, plus any that still have stock on a shelf. */
  private async stock(): Promise<{ products: ProductDto[]; quants: QuantRow[] }> {
    const [live, quants] = await Promise.all([this.d.repo.listLive(), this.d.engine.allQuants()]);
    const held = await this.d.repo.findByVariantIds([...new Set(quants.map((q) => q.variantId))]);
    const byId = new Map([...live, ...held].map((p) => [p.id, p]));
    return { products: await this.d.products.toDtos([...byId.values()]), quants };
  }

  /* ── rack view ───────────────────────────────────────────────────────── */

  async rackBoard(): Promise<RackBoardDto> {
    const [{ warehouses, locations }, { products, quants }] = await Promise.all([this.places(), this.stock()]);
    const items = itemsOf(products);
    const at = new Map<string, RackItemDto[]>();
    for (const q of quants) {
      const i = items.get(q.variantId);
      if (!i) continue;
      const image = i.product.variants.find((v) => v.id === i.variantId)?.image ?? i.product.image;
      const list = at.get(q.locationId) ?? [];
      list.push({ ...ref(i), unit: i.product.unitShort, image: image?.thumbUrl ?? null, quantity: q.qty, reserved: q.reserved });
      at.set(q.locationId, list);
    }

    // An archived location shows only while it, or something inside it, still holds stock.
    const byId = new Map(locations.map((l) => [l.id, l]));
    const shown = new Set<string>();
    for (const l of locations) {
      if (l.archived && !at.has(l.id)) continue;
      for (let c: typeof l | undefined = l; c && !shown.has(c.id); c = c.parentId ? byId.get(c.parentId) : undefined) shown.add(c.id);
    }

    const cache = new Map(locations.map((l) => [l.id, l] as const));
    for (const w of warehouses) cache.set(w.id, w);
    const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
    const out = await Promise.all(
      warehouses.map(async (w) => ({
        archived: w.archived,
        id: w.id,
        name: w.name,
        locations: await Promise.all(
          locations
            .filter((l) => l.warehouseId === w.id && shown.has(l.id))
            .sort((a, b) => byName(a.name, b.name))
            .map(async (l) => ({
              id: l.id,
              parentId: l.parentId ?? null,
              name: l.name,
              path: await locationPath(this.d.masters, l, cache),
              quality: l.locationType === 'QUALITY',
              archived: l.archived,
              items: (at.get(l.id) ?? []).sort((a, b) => byName(a.label, b.label)),
            })),
        ),
      })),
    );
    return {
      warehouses: out
        .filter((w) => !w.archived || w.locations.some((l) => l.items.length > 0))
        .sort((a, b) => byName(a.name, b.name))
        .map(({ archived: _, ...w }) => w),
    };
  }

  /* ── analytics ───────────────────────────────────────────────────────── */

  async analytics(input: AnalyticsInput): Promise<StockAnalyticsDto> {
    const { money } = input;
    const now = this.d.now();
    const today = dayNumber(now);
    const firstDay = today - (input.days - 1);
    const from = new Date(firstDay * DAY - IST_MS);
    const [{ warehouses, locations }, { products, quants }, moves] = await Promise.all([
      this.places(),
      this.stock(),
      this.d.engine.movesBetween(from, new Date(now.getTime() + 1)),
    ]);
    const inCategory = (p: ProductDto) => !input.categoryId || p.categoryId === input.categoryId;
    const items = itemsOf(products.filter(inCategory));
    const inScope = new Set(locations.filter((l) => !input.warehouseId || l.warehouseId === input.warehouseId).map((l) => l.id));
    const here = quants.filter((q) => inScope.has(q.locationId) && items.has(q.variantId));
    const worth = (i: Item, qty: number): number | null => (money && i.cost !== null ? qty * i.cost : null);
    const total = (values: Array<number | null>): number | null => (money ? rupees(values.reduce<number>((n, v) => n + (v ?? 0), 0)) : null);

    const held = new Map<string, number>();
    for (const q of here) held.set(q.variantId, (held.get(q.variantId) ?? 0) + q.qty);

    // Value by warehouse and by category.
    const warehouseOf = new Map(locations.map((l) => [l.id, l.warehouseId]));
    const group = (keyOf: (q: QuantRow) => string | null, nameOf: (key: string | null) => string) => {
      const groups = new Map<string | null, { variants: Set<string>; values: Array<number | null> }>();
      for (const q of here) {
        const key = keyOf(q);
        const g = groups.get(key) ?? { variants: new Set<string>(), values: [] };
        g.variants.add(q.variantId);
        g.values.push(worth(items.get(q.variantId)!, q.qty));
        groups.set(key, g);
      }
      return [...groups]
        .map(([id, g]) => ({ id, name: nameOf(id), items: g.variants.size, value: total(g.values) }))
        .sort((a, b) => (b.value ?? b.items) - (a.value ?? a.items));
    };
    const categoryNames = new Map(products.map((p) => [p.categoryId, p.categoryName]));
    const byWarehouse = group(
      (q) => warehouseOf.get(q.locationId) ?? null,
      (id) => warehouses.find((w) => w.id === id)?.name ?? '?',
    );
    const byCategory = group(
      (q) => items.get(q.variantId)!.product.categoryId,
      (id) => categoryNames.get(id) ?? 'No category',
    );

    // Low and out follow the product's minimum level, which is company-wide.
    const live = products.filter((p) => !p.archived && inCategory(p));
    const levels = live.map((p) => ({ p, level: inventoryLevelOf(p.onHand, p.minLevel) }));
    const count = (level: string) => levels.filter((x) => x.level === level).length;
    const toOrder = levels
      .flatMap(({ p, level }) => (level === 'OK' ? [] : [{ productId: p.id, name: p.name, unit: p.unitShort, onHand: p.onHand, minLevel: p.minLevel, level }]))
      .sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name) : a.level === 'OUT' ? -1 : 1));

    // Age: days since it was last delivered or removed by hand from here, else since it first came in.
    const usage = await this.d.engine.usage([...held.keys()], input.warehouseId ? [...inScope] : null);
    const aged = [...held].map(([variantId, onHand]) => {
      const i = items.get(variantId)!;
      const u = usage.get(variantId);
      const since = u?.lastUsed ?? u?.firstIn ?? null;
      return {
        ...ref(i),
        unit: i.product.unitShort,
        onHand,
        days: since ? Math.max(0, today - dayNumber(since)) : 0,
        neverUsed: !u?.lastUsed,
        value: money && i.cost !== null ? rupees(onHand * i.cost) : null,
      };
    });
    const bucketOf = (days: number) => AGE_BUCKETS[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3];
    const old = aged.filter((a) => a.days > OLD_DAYS);

    const noCostItems = [...held.keys()].map((v) => items.get(v)!).filter((i) => i.cost === null).map(ref);

    return {
      money,
      totals: {
        value: total([...held].map(([v, qty]) => worth(items.get(v)!, qty))),
        inStock: held.size,
        low: count('LOW'),
        out: count('OUT'),
        old: old.length,
        oldValue: total(old.map((a) => a.value)),
        noCost: noCostItems.length,
      },
      byWarehouse,
      byCategory,
      health: { ok: count('OK'), low: count('LOW'), out: count('OUT'), toOrder },
      movement: this.movement(moves, items, inScope, firstDay, today, input.days > 90 ? 'month' : 'week', money),
      topMoving: this.topMoving(moves, items, inScope),
      ageing: {
        buckets: AGE_BUCKETS.map((key) => {
          const inBucket = aged.filter((a) => bucketOf(a.days) === key);
          return { key, items: inBucket.length, value: total(inBucket.map((a) => a.value)) };
        }),
        items: aged.sort((a, b) => b.days - a.days || a.label.localeCompare(b.label)),
      },
      noCostItems,
    };
  }

  /** Stock crossing into or out of what is being looked at; moves within it count as neither. */
  private movement(
    moves: Move[],
    items: Map<string, Item>,
    inScope: Set<string>,
    firstDay: number,
    today: number,
    by: 'week' | 'month',
    money: boolean,
  ): StockAnalyticsDto['movement'] {
    const startOf = (day: number): string =>
      by === 'month' ? `${dateOfDay(day).slice(0, 7)}-01` : dateOfDay(firstDay + Math.floor((day - firstDay) / 7) * 7);
    const periods = new Map<string, { in: number; out: number }>();
    for (let day = firstDay; day <= today; day += 1) if (!periods.has(startOf(day))) periods.set(startOf(day), { in: 0, out: 0 });
    for (const m of moves) {
      const item = items.get(m.variantId);
      const arrives = !!m.toLocationId && inScope.has(m.toLocationId);
      const leaves = !!m.fromLocationId && inScope.has(m.fromLocationId);
      const period = periods.get(startOf(dayNumber(m.at)));
      if (!item || !period || arrives === leaves) continue;
      period[arrives ? 'in' : 'out'] += money ? m.qty * (item.cost ?? 0) : 1;
    }
    return {
      by,
      periods: [...periods].map(([start, p]) => {
        const [, month, day] = start.split('-').map(Number) as [number, number, number];
        return {
          start,
          label: by === 'month' ? MONTHS[month - 1]! : `${day} ${MONTHS[month - 1]}`,
          in: rupees(p.in),
          out: rupees(p.out),
        };
      }),
    };
  }

  private topMoving(moves: Move[], items: Map<string, Item>, inScope: Set<string>): StockAnalyticsDto['topMoving'] {
    const times = new Map<string, number>();
    for (const m of moves) {
      if (m.type !== 'DELIVERY' && m.type !== 'MANUAL_OUT' && !(m.type === 'CUT' && m.fromLocationId)) continue;
      if (!items.has(m.variantId) || !m.fromLocationId || !inScope.has(m.fromLocationId)) continue;
      times.set(m.variantId, (times.get(m.variantId) ?? 0) + 1);
    }
    return [...times]
      .map(([v, n]) => ({ ...ref(items.get(v)!), times: n }))
      .sort((a, b) => b.times - a.times || a.label.localeCompare(b.label))
      .slice(0, 10);
  }
}
