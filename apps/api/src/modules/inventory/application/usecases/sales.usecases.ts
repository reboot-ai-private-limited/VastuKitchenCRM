import { entryFor, unitNote } from './lineUnits.js';
import { type ProjectOrderStatusDto,
  chargeTotals,
  salesLineTotals,
  type CreateSoBodyDto,
  type DeliveryDto,
  type ListDeliveriesQueryDto,
  type ListSoQueryDto,
  type SalesOrderDto,
  type SoStatus,
  type UpdateSoBodyDto,
  type ValidateDeliveryBodyDto,
  cutFromFeet,
  type CutUnit, type CutSize, cutsFrom, fitsIn, formatSize, leftoversOf, roundFeet, sizeAmount, type OffcutPreviewBodyDto, type OffcutPreviewDto} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { CutPieceRepositoryPort } from '../../domain/cutPiece.entity.js';
import { planCuts } from '../../domain/cutPlan.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import {
  reservedOf,
  type Delivery,
  type NewSoLine,
  type Reservation,
  type SalesOrder,
  type SalesRepositoryPort,
} from '../../domain/sales.entity.js';
import { filterOptions, movementScope } from './listScope.js';
import type { Actor } from './masters.usecases.js';
import { namesOf, type ProjectLookup } from './projectLookup.js';
import type { ProductService, UserNames } from './products.usecases.js';

export interface SalesDeps {
  /** Leftovers, for lines sold in cut lengths. */
  cutPieces?: CutPieceRepositoryPort | undefined;
  repo: SalesRepositoryPort;
  masters: MasterRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  /** Project names, for orders tied to one. */
  projects?: ProjectLookup | undefined;
  onStockMoved?: ((variantIds: string[]) => Promise<void>) | undefined;
  /** May a quotation be made by hand (not from a project BOQ)? Asked each time. */
  allowStandalone?: (() => Promise<boolean>) | undefined;
}

const sumByLocation = (rs: Reservation[]): Reservation[] => {
  const m = new Map<string, number>();
  for (const r of rs) m.set(r.locationId, (m.get(r.locationId) ?? 0) + r.quantity);
  return [...m].map(([locationId, quantity]) => ({ locationId, quantity }));
};

type CutLine = { cutLength?: number | null; cutWidth?: number | null; barLength?: number | null; barWidth?: number | null };
const cutOf = (l: CutLine): CutSize => ({ length: l.cutLength ?? 0, width: l.cutWidth ?? null });
const barOf = (l: CutLine): CutSize => ({ length: l.barLength ?? 0, width: l.barWidth ?? null });
const SLACK = 0.001;
type Offcut = CutSize & { locationId: string };
/** " · cut 12 ft" on anything sold in cut lengths, so every screen and print says so. */
const cutNote = (l: { cutLength?: number | null; cutWidth?: number | null; cutUnit?: CutUnit }) => {
  if (!l.cutLength) return '';
  const unit = l.cutUnit ?? 'ft';
  if (unit === 'ft') return ` · cut ${formatSize(cutOf(l))}`;
  return ` · cut ${cutFromFeet(l.cutLength, unit)}${l.cutWidth ? ` × ${cutFromFeet(l.cutWidth, unit)}` : ''} ${unit}`;
};

const customerNeeded = () =>
  AppError.badRequest('Pick a customer.', [{ path: ['customer', 'id'], message: 'Pick a customer.' }]);

export class SalesService {
  constructor(private readonly d: SalesDeps) {}

  /* ── shaping ─────────────────────────────────────────────────────────── */

  /** How much of each line can go out now: what is set aside, counted in pieces for cut lines. */
  private async covered(lines: Delivery['lines']): Promise<Map<string, number>> {
    const cutIds = lines.filter((l) => l.cutLength).map((l) => l.id);
    const held = cutIds.length > 0 ? ((await this.d.cutPieces?.heldBy(cutIds)) ?? []) : [];
    return new Map(
      lines.map((l) => {
        if (!l.cutLength) return [l.id, reservedOf(l)];
        const fromPieces = held.filter((p) => p.holdLineId === l.id).reduce((n, p) => n + (p.holdCuts ?? 0), 0);
        const fromBars = reservedOf(l) * cutsFrom(barOf(l), cutOf(l));
        return [l.id, Math.min(l.expected, fromPieces + fromBars)];
      }),
    );
  }

  private async availability(r: Delivery): Promise<'READY' | 'PARTIAL' | 'WAITING'> {
    const covered = await this.covered(r.lines);
    const need = r.lines.reduce((n, l) => n + l.expected, 0);
    const have = r.lines.reduce((n, l) => n + (covered.get(l.id) ?? 0), 0);
    return have >= need ? 'READY' : have > 0 ? 'PARTIAL' : 'WAITING';
  }

  async soDtos(orders: SalesOrder[]): Promise<SalesOrderDto[]> {
    const variantIds = orders.flatMap((o) => o.lines.map((l) => l.variantId));
    const info = await this.d.products.variantInfo(variantIds);
    const levels = await this.d.engine.levels(variantIds);
    const names = new Map(
      (await this.d.users.find([...new Set(orders.map((o) => o.createdById).filter((x): x is string => !!x))])).map((u) => [u.id, u.name]),
    );
    const projects = await namesOf(this.d.projects, orders.map((o) => o.projectId));
    return Promise.all(
      orders.map(async (o) => {
        const lines = o.lines.map((l) => {
          const i = info.get(l.variantId);
          const t = salesLineTotals(l.quantity, l.freeQuantity, l.unitPrice, l.discountPercent, l.gstPercent, l.per ?? 1);
          const lv = levels.get(l.variantId);
          return {
            id: l.id,
            productId: l.productId,
            variantId: l.variantId,
            code: i?.code ?? '?',
            label: `${i?.label ?? 'Unknown product'}${cutNote(l)}${unitNote(l, i?.unit)}`,
            per: l.per ?? 1,
            perName: l.perName ?? null,
            choices: l.cutLength ? [] : (i?.choices ?? []),
            entry: l.entry ?? null,
            unit: l.cutLength ? 'pieces' : (i?.unit ?? null),
            cutLength: l.cutLength ?? null,
            cutUnit: l.cutUnit ?? 'ft',
            barLength: i?.cutLength ?? null,
            cutWidth: l.cutWidth ?? null,
            barWidth: i?.cutWidth ?? null,
            quantity: l.quantity,
            freeQuantity: l.freeQuantity,
            deliveredQuantity: l.deliveredQuantity,
            unitPrice: l.unitPrice,
            discountPercent: l.discountPercent,
            gstPercent: l.gstPercent,
            amount: t.amount,
            tax: t.tax,
            total: t.total,
            discount: t.discount,
            gross: t.gross,
            free: (lv?.onHand ?? 0) - (lv?.reserved ?? 0),
          };
        });
        return {
          id: o.id,
          number: o.number,
          status: o.status,
          customer: o.customer,
          projectId: o.projectId,
          projectName: o.projectId ? (projects.get(o.projectId) ?? null) : null,
          source: o.source,
          deliveryDate: o.deliveryDate,
          note: o.note,
          lines: lines.map(({ discount: _d, gross: _g, ...l }) => l),
          charges: o.charges.map((c) => ({ ...c, ...chargeTotals([c]) })),
          subtotal: lines.reduce((n, l) => n + l.gross, 0),
          discountAmount: lines.reduce((n, l) => n + l.discount, 0),
          chargesAmount: chargeTotals(o.charges).amount,
          taxAmount: lines.reduce((n, l) => n + l.tax, 0) + chargeTotals(o.charges).tax,
          total: lines.reduce((n, l) => n + l.total, 0) + chargeTotals(o.charges).total,
          ...(() => {
            // Delivered value: each line's figures in proportion to what went out.
            const part = (v: number, l: { quantity: number; deliveredQuantity: number }) => (l.quantity > 0 ? Math.round((v * l.deliveredQuantity) / l.quantity) : 0);
            const extra = chargeTotals(o.lines.some((l) => l.deliveredQuantity > 0) ? o.charges : []);
            return {
              deliveredChargesAmount: extra.amount,
              deliveredSubtotal: lines.reduce((n, l) => n + part(l.gross, l), 0),
              deliveredDiscountAmount: lines.reduce((n, l) => n + part(l.discount, l), 0),
              deliveredTaxAmount: lines.reduce((n, l) => n + part(l.tax, l), 0) + extra.tax,
              deliveredTotal: lines.reduce((n, l) => n + part(l.total, l), 0) + extra.total,
            };
          })(),
          deliveries: await Promise.all(
            (await this.d.repo.deliveriesOfSo(o.id)).map(async (r) => ({
              id: r.id,
              number: r.number,
              status: r.status,
              availability: await this.availability(r),
              early: r.early
                ? { by: (await this.d.users.find([r.early.byId]))[0]?.name ?? 'Someone', at: r.early.at.toISOString(), reason: r.early.reason }
                : null,
            })),
          ),
          createdBy: o.createdById ? { id: o.createdById, name: names.get(o.createdById) ?? 'Staff' } : null,
          createdAt: o.createdAt.toISOString(),
          confirmedAt: o.confirmedAt?.toISOString() ?? null,
        };
      }),
    );
  }

  async deliveryDtos(deliveries: Delivery[]): Promise<DeliveryDto[]> {
    const orders = new Map(
      await Promise.all([...new Set(deliveries.map((r) => r.soId))].map(async (id) => [id, await this.d.repo.findSo(id)] as const)),
    );
    const info = await this.d.products.variantInfo(deliveries.flatMap((r) => r.lines.map((l) => l.variantId)));
    const names = new Map(
      (await this.d.users.find([...new Set(deliveries.flatMap((r) => [r.doneById, r.early?.byId]).filter((x): x is string => !!x))])).map((u) => [u.id, u.name]),
    );
    return Promise.all(
      deliveries.map(async (r) => {
        const so = orders.get(r.soId);
        const covered = r.status === 'READY' ? await this.covered(r.lines) : new Map<string, number>();
        const held = r.status === 'READY' ? ((await this.d.cutPieces?.heldBy(r.lines.map((l) => l.id))) ?? []) : [];
        const early = r.early ? { by: names.get(r.early.byId) ?? 'Someone', at: r.early.at.toISOString(), reason: r.early.reason } : null;
        return {
          early,
          beforeDispatch: r.status === 'READY' && !!so?.projectId && !!(await this.d.projects?.dispatchPending?.(so.projectId)),
          id: r.id,
          number: r.number,
          status: r.status,
          availability: await this.availability(r),
          salesOrderId: r.soId,
          salesOrderNumber: so?.number ?? '?',
          customerName: so?.customer.name ?? null,
          lines: await Promise.all(
            r.lines.map(async (l) => {
              const i = info.get(l.variantId);
              const same = (so?.lines ?? []).filter((x) => x.variantId === l.variantId && (x.cutLength ?? null) === (l.cutLength ?? null) && (x.cutWidth ?? null) === (l.cutWidth ?? null));
              return {
                id: l.id,
                productId: l.productId,
                variantId: l.variantId,
                code: i?.code ?? '?',
                label: `${i?.label ?? 'Unknown product'}${cutNote(l)}`,
                unit: l.cutLength ? 'pieces' : (i?.unit ?? null),
                expected: l.expected,
                reserved: covered.get(l.id) ?? 0,
                delivered: l.delivered,
                cutLength: l.cutLength ?? null,
                barLength: l.cutLength ? null : (i?.cutLength ?? null),
                cutWidth: l.cutWidth ?? null,
                barWidth: l.cutLength ? (l.barWidth ?? null) : (i?.cutWidth ?? null),
                pieces: await Promise.all(
                  held
                    .filter((p) => p.holdLineId === l.id)
                    .map(async (p) => ({ code: p.code, length: p.length, width: p.width ?? null, cuts: p.holdCuts ?? 0, location: await this.d.products.locationName(p.locationId) })),
                ),
                orderedTotal: same.reduce((n, x) => n + x.quantity, 0),
                deliveredSoFar: same.reduce((n, x) => n + x.deliveredQuantity, 0),
                from:
                  r.status === 'READY'
                    ? await Promise.all(
                        sumByLocation(l.reservations).map(async (x) => ({
                          location: await this.d.products.locationName(x.locationId),
                          quantity: x.quantity,
                        })),
                      )
                    : [],
              };
            }),
          ),
          doneAt: r.doneAt?.toISOString() ?? null,
          doneBy: r.doneById ? { id: r.doneById, name: names.get(r.doneById) ?? 'Staff' } : null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  }

  /* ── checks ──────────────────────────────────────────────────────────── */

  private async lines(input: CreateSoBodyDto['lines'], before: SalesOrder['lines'] = []): Promise<NewSoLine[]> {
    const info = await this.d.products.variantInfo(input.map((l) => l.variantId));
    // A screen that does not send cut lengths (an older app) keeps them: matched in order, per product.
    const spare = before.map((l) => ({ variantId: l.variantId, cutLength: l.cutLength ?? null, cutWidth: l.cutWidth ?? null, cutUnit: l.cutUnit, quantity: l.quantity, entry: l.entry ?? null, perName: l.perName ?? null, per: l.per ?? 1 }));
    return input.map((l) => {
      const i = info.get(l.variantId);
      if (!i || i.archived) throw AppError.badRequest('A product on this order is missing or archived.');
      const at = spare.findIndex((x) => x.variantId === l.variantId);
      const [was] = at >= 0 ? spare.splice(at, 1) : [];
      const cutLength = l.cutLength !== undefined ? l.cutLength : (was?.cutLength ?? null);
      // A bar has no width; a sheet needs both sides.
      const cutWidth = cutLength && i.cutWidth ? (l.cutWidth ?? was?.cutWidth ?? null) : null;
      if (cutLength && i.cutWidth && !cutWidth) throw AppError.badRequest(`Enter both sides of the cut for ${i.code}.`);
      if (cutLength && (!i.cutLength || !fitsIn({ length: cutLength, width: cutWidth }, { length: i.cutLength, width: i.cutWidth })))
        throw AppError.badRequest(`${i.code} cannot be cut to ${formatSize({ length: cutLength, width: cutWidth })}.`);
      if (cutLength && !Number.isInteger(l.quantity)) throw AppError.badRequest('Enter a whole number of pieces.');
      return {
        cutLength,
        cutUnit: l.cutUnit ?? was?.cutUnit ?? 'ft',
        barLength: cutLength ? i.cutLength : null,
        cutWidth,
        barWidth: cutLength ? i.cutWidth : null,
        productId: i.productId,
        variantId: l.variantId,
        quantity: l.quantity,
        freeQuantity: l.freeQuantity,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent,
        gstPercent: l.gstPercent ?? i.gstPercent ?? 0,
        // A saved line keeps its box size, so changing the product later does not reprice it.
        per: was?.per ?? i.per,
        perName: was ? (was.perName ?? null) : i.perName,
        entry: cutLength ? null : entryFor(l.entry, was, l.quantity, i.choices),
      };
    });
  }

  private async require(id: string): Promise<SalesOrder> {
    const so = await this.d.repo.findSo(id);
    if (!so) throw AppError.notFound('Sales order not found.');
    return so;
  }
  private async one(so: SalesOrder): Promise<SalesOrderDto> {
    return (await this.soDtos([so]))[0] as SalesOrderDto;
  }

  private async recompute(soId: string): Promise<void> {
    const ds = await this.d.repo.deliveriesOfSo(soId);
    const ready = ds.some((r) => r.status === 'READY');
    const done = ds.some((r) => r.status === 'DONE');
    let closed: SoStatus = 'DELIVERED';
    if (!ready && done) {
      const so = await this.d.repo.findSo(soId);
      if (so?.lines.some((l) => l.deliveredQuantity < l.quantity)) closed = 'CLOSED_SHORT';
    }
    const status: SoStatus = ready ? (done ? 'PARTLY_DELIVERED' : 'CONFIRMED') : done ? closed : 'CANCELLED';
    await this.d.repo.setSoStatus(soId, status);
  }

  /* ── straight to the customer (goods bought for this order skip the shelf) ───── */

  /** The system place goods pass through on their way to the customer: archived, so no picker offers it, and always empty after. */
  async directLocationId(): Promise<string> {
    const name = 'Direct to site';
    const have = await this.d.masters.findByName('location', name);
    if (have) return have.id;
    const wh = (await this.d.masters.list({ kind: 'warehouse', includeArchived: false }, { page: 1, pageSize: 1 })).items[0];
    if (!wh) throw AppError.conflict('Add a warehouse under Masters first.');
    const made = await this.d.masters.create({
      kind: 'location', name, shortName: null, address: null, percent: null, gstin: null, phone: null,
      warehouseId: wh.id, parentId: wh.id, locationType: 'INTERNAL',
    } as never);
    if (!made.ok) throw AppError.conflict('Could not set up the direct delivery place.');
    await this.d.masters.update(made.master.id, { archived: true });
    return made.master.id;
  }

  /** What the receiving screen shows about the order the goods are for. */
  async directTarget(soId: string): Promise<{ number: string; customerName: string; projectId: string | null; open: boolean; beforeDispatch: boolean } | null> {
    const so = await this.d.repo.findSo(soId);
    const pending = so?.projectId ? await this.d.projects?.dispatchPending?.(so.projectId) : null;
    return so ? { beforeDispatch: !!pending, number: so.number, customerName: so.customer.name, projectId: so.projectId, open: so.status === 'CONFIRMED' || so.status === 'PARTLY_DELIVERED' } : null;
  }

  /** Can the order take these straight from the vendor? It must be open, and never more than it still lacks. */
  async checkDirect(soId: string, lines: { variantId: string; quantity: number }[], earlyReason?: string): Promise<void> {
    const so = await this.require(soId);
    await this.earlyFor(soId, earlyReason);
    if (so.status !== 'CONFIRMED' && so.status !== 'PARTLY_DELIVERED') {
      throw AppError.conflict('The customer order is not open. Put the goods away in a location instead.');
    }
    const need = new Map<string, number>();
    for (const l of so.lines.filter((x) => !x.cutLength)) need.set(l.variantId, (need.get(l.variantId) ?? 0) + Math.max(0, l.quantity - l.deliveredQuantity));
    const got = new Map<string, number>();
    for (const l of lines) got.set(l.variantId, (got.get(l.variantId) ?? 0) + l.quantity);
    for (const [variantId, q] of got) {
      if (q > (need.get(variantId) ?? 0)) {
        throw AppError.badRequest('More than the customer order still needs, or a product that is not on it. Put that part away in a location.');
      }
    }
  }

  /** The goods arrived and went straight out: the order's delivery shrinks by that much, and a finished delivery records it. */
  async deliverDirect(
    actor: Actor,
    soId: string,
    lines: { productId: string; variantId: string; quantity: number }[],
    note: string,
    fromLocationId: string,
    earlyReason?: string,
  ): Promise<void> {
    const at = this.d.now();
    const early = await this.earlyFor(soId, earlyReason, actor);
    const open = (await this.d.repo.deliveriesOfSo(soId)).filter((r) => r.status === 'READY');
    for (const l of lines) {
      let left = l.quantity;
      for (const del of open) {
        for (const dl of del.lines.filter((x) => x.variantId === l.variantId && !x.cutLength)) {
          const by = Math.min(left, dl.expected);
          if (by <= 0) continue;
          const freed = await this.d.repo.trimExpected(del.id, dl.id, by);
          for (const f of freed ?? []) await this.d.engine.release(l.variantId, f.locationId, f.quantity);
          left -= by;
        }
      }
    }
    for (const del of open) {
      const now = await this.d.repo.findDelivery(del.id);
      if (now && now.status === 'READY' && now.lines.every((x) => x.expected <= 0)) await this.d.repo.cancelDelivery(del.id);
    }
    const done = await this.d.repo.createDelivery({
      number: await this.d.repo.nextNumber('DLV', at.getFullYear()),
      soId,
      lines: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, expected: l.quantity })),
    });
    const claimed = await this.d.repo.claimDelivery(done.id, {
      doneById: actor.id,
      at,
      delivered: done.lines.map((x) => ({ lineId: x.id, quantity: x.expected })),
      early: early?.record ?? null,
    });
    for (const l of lines) {
      await this.d.engine.applyMove({
        productId: l.productId,
        variantId: l.variantId,
        type: 'DELIVERY',
        qty: l.quantity,
        fromLocationId,
        toLocationId: null,
        note: `${claimed?.after.number ?? done.number} straight to the customer (${note})`,
        byId: actor.id,
        at,
      });
      await this.d.repo.addDelivered(soId, l.variantId, l.quantity);
    }
    await this.recompute(soId);
    await this.d.audit.record({
      actor,
      action: 'delivery.direct',
      entity: 'delivery',
      entityId: done.id,
      entityLabel: claimed?.after.number ?? done.number,
      after: { from: note, lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })) },
    });
    await this.moved(lines.map((l) => l.variantId));
    if (early) await this.d.projects?.wentEarly?.(actor, early.projectId, { number: claimed?.after.number ?? done.number, reason: early.record.reason });
  }

  /* ── reservation ─────────────────────────────────────────────────────── */

  /** Sets aside what is free for the lines of one delivery that still lack stock. */
  private async reserveLines(delivery: Delivery): Promise<void> {
    for (const l of delivery.lines) {
      let need = l.expected - reservedOf(l);
      if (l.cutLength) {
        // Leftovers first; `need` becomes the full bars still missing.
        const missing = l.expected - ((await this.covered([l])).get(l.id) ?? 0);
        if (missing <= 0 || !this.d.cutPieces) continue;
        const cut = cutOf(l);
        const free = await this.d.cutPieces.availableFor(await this.d.products.sameKind(l.variantId), Math.min(cut.length, cut.width ?? cut.length));
        const plan = planCuts(free, missing, cut, barOf(l));
        let held = 0;
        for (const h of plan.holds) {
          const piece = free.find((p) => p.id === h.pieceId);
          if (piece && (await this.d.cutPieces.hold(piece.id, piece.length, l.id, h.cuts, piece.width ?? null))) held += h.cuts;
        }
        need = Math.ceil((missing - held) / Math.max(1, cutsFrom(barOf(l), cut)));
      }
      if (need <= 0) continue;
      const got = await this.d.engine.reserve(l.variantId, need);
      if (got.length === 0) continue;
      const ok = await this.d.repo.addReservations(delivery.id, l.id, got);
      // The delivery was cancelled meanwhile: give it straight back.
      if (!ok) for (const g of got) await this.d.engine.release(l.variantId, g.locationId, g.quantity);
    }
  }

  /** New stock arrived (or was freed): the oldest waiting deliveries get it first. */
  async allocate(variantIds: string[]): Promise<void> {
    if (variantIds.length === 0) return;
    // A new leftover of one length may serve an order waiting on another length of the same kind.
    const kin = new Set((await Promise.all(variantIds.map((id) => this.d.products.sameKind(id)))).flat());
    for (const delivery of await this.d.repo.readyDeliveriesFor([...kin])) {
      await this.reserveLines(delivery);
    }
    await this.moved(variantIds);
  }

  /** Tells whoever follows stock (project BOQs). A failure there never undoes the stock move. */
  private async moved(variantIds: string[]): Promise<void> {
    try {
      await this.d.onStockMoved?.(variantIds);
    } catch {
      /* the next to-do change looks again */
    }
  }

  private async releaseAll(delivery: Delivery, only?: Map<string, number>): Promise<void> {
    for (const l of delivery.lines) {
      if (l.cutLength) await this.releasePieces([l.id]);
      for (const r of sumByLocation(l.reservations)) {
        const give = only ? Math.min(r.quantity, only.get(`${l.id}:${r.locationId}`) ?? 0) : r.quantity;
        await this.d.engine.release(l.variantId, r.locationId, give);
      }
    }
  }

  /* ── replacements for returned goods ─────────────────────────────────── */

  /** A new waiting delivery on the order for goods a customer sent back and is owed again. */
  async openReplacement(soId: string, lines: { productId: string; variantId: string; quantity: number }[]): Promise<{ id: string; number: string }> {
    const delivery = await this.d.repo.createDelivery({
      number: await this.d.repo.nextNumber('DLV', this.d.now().getFullYear()),
      soId,
      lines: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, expected: l.quantity })),
    });
    for (const l of lines) await this.d.repo.takeBackDelivered(soId, l.variantId, l.quantity);
    await this.recompute(soId);
    // Oldest waiting deliveries get free stock first; this new one joins the queue.
    await this.allocate(lines.map((l) => l.variantId));
    return { id: delivery.id, number: delivery.number };
  }

  /** Undoes `openReplacement`, only while nothing of it has gone out. */
  async dropReplacement(actor: Actor, deliveryId: string, lines: { variantId: string; quantity: number }[]): Promise<void> {
    const delivery = await this.d.repo.findDelivery(deliveryId);
    if (!delivery || delivery.status !== 'READY') throw AppError.conflict('The replacement was already sent or cancelled, so this return cannot be cancelled.');
    for (const l of lines) await this.d.repo.addDelivered(delivery.soId, l.variantId, l.quantity);
    await this.cancelDelivery(actor, deliveryId);
  }

  private async releasePieces(lineIds: string[]): Promise<void> {
    for (const p of (await this.d.cutPieces?.heldBy(lineIds)) ?? []) {
      await this.d.cutPieces!.settle(p.id, { status: 'AVAILABLE', length: p.length, width: p.width ?? null });
    }
  }

  /**
   * What sending `count` pieces of a cut line takes: from the leftovers set aside first, then from the
   * bars or sheets set aside, and what would be left of each.
   */
  private async cutting(l: Delivery['lines'][number], count: number) {
    const cut = cutOf(l);
    const bar = barOf(l);
    let left = count;
    const held = ((await this.d.cutPieces?.heldBy([l.id])) ?? []).map((piece) => {
      const take = Math.min(left, piece.holdCuts ?? 0);
      left -= take;
      return { piece, take, rest: leftoversOf({ length: piece.length, width: piece.width ?? null }, cut, take) };
    });
    const perBar = Math.max(1, cutsFrom(bar, cut));
    const sources = sumByLocation(l.reservations).map((r) => {
      const bars = Math.min(r.quantity, Math.ceil(left / perBar));
      const rest: CutSize[] = [];
      for (let b = 0; b < bars; b += 1) {
        const cuts = Math.min(left, perBar);
        left -= cuts;
        rest.push(...leftoversOf(bar, cut, cuts));
      }
      return { ...r, bars, rest };
    });
    return { held, sources };
  }

  /** The leftovers `cutting` expects, each with where it will be. */
  private expectedOffcuts(plan: Awaited<ReturnType<SalesService['cutting']>>): Offcut[] {
    return [
      ...plan.held.filter((h) => h.take > 0).flatMap((h) => h.rest.map((x) => ({ ...x, locationId: h.piece.locationId }))),
      ...plan.sources.flatMap((s) => s.rest.map((x) => ({ ...x, locationId: s.locationId }))),
    ];
  }

  /** For the delivery screen: the sheet leftovers to check before saving. Changes nothing. */
  async offcutPreview(deliveryId: string, body: OffcutPreviewBodyDto): Promise<OffcutPreviewDto[]> {
    const delivery = await this.d.repo.findDelivery(deliveryId);
    if (!delivery) throw AppError.notFound('Delivery not found.');
    const out: OffcutPreviewDto[] = [];
    for (const asked of body.lines) {
      const l = delivery.lines.find((x) => x.id === asked.lineId);
      if (!l?.cutWidth) continue;
      const offcuts = this.expectedOffcuts(await this.cutting(l, asked.quantity));
      out.push({
        lineId: l.id,
        offcuts: await Promise.all(offcuts.map(async (o) => ({ length: o.length, width: o.width as number, locationId: o.locationId, location: await this.d.products.locationName(o.locationId) }))),
      });
    }
    return out;
  }

  /** Staff may reshape sheet leftovers, never add to them. Checked before anything is written. */
  private async assertOffcuts(l: Delivery['lines'][number], count: number, offcuts: Offcut[]): Promise<void> {
    if (!l.cutWidth) throw AppError.badRequest('Leftovers are only entered by hand for sheets.');
    const expected = this.expectedOffcuts(await this.cutting(l, count));
    const places = new Set(expected.map((x) => x.locationId));
    const area = (x: CutSize[]) => x.reduce((n, s) => n + sizeAmount(s), 0);
    if (offcuts.some((o) => !places.has(o.locationId) || !fitsIn(o, barOf(l))) || area(offcuts) > area(expected) + SLACK)
      throw AppError.badRequest('The leftovers are more than what the sheets can give.');
  }

  /**
   * Sends `count` pieces of a cut line. What is left of each bar or sheet is saved as a cut piece where
   * it was; `edited` replaces those leftovers with what staff found. What was not used goes back.
   */
  private async deliverCuts(actor: Actor, delivery: Delivery, l: Delivery['lines'][number], count: number, requestId: string | undefined, edited?: Offcut[]) {
    const plan = await this.cutting(l, count);
    const offcuts: Offcut[] = edited ? [...edited] : [];
    for (const { piece, take, rest } of plan.held) {
      const [first, ...others] = edited && take > 0 ? [] : rest;
      await this.d.cutPieces!.settle(
        piece.id,
        first ? { status: 'AVAILABLE', length: first.length, width: first.width ?? null } : { status: 'USED', length: 0, width: piece.width ? 0 : null },
      );
      if (!edited) offcuts.push(...others.map((x) => ({ ...x, locationId: piece.locationId })));
    }
    const so = await this.d.repo.findSo(delivery.soId);
    const at = delivery.doneAt ?? this.d.now();
    for (const r of plan.sources) {
      if (r.bars > 0) {
        await this.d.engine.applyMove({
          productId: l.productId,
          variantId: l.variantId,
          type: 'DELIVERY',
          qty: r.bars,
          fromLocationId: r.locationId,
          toLocationId: null,
          fromReserved: true,
          note: delivery.number,
          byId: actor.id,
          at,
          requestId: requestId ? `${requestId}:${l.id}:${r.locationId}` : undefined,
        });
        if (!edited) offcuts.push(...r.rest.map((x) => ({ ...x, locationId: r.locationId })));
      }
      await this.d.engine.release(l.variantId, r.locationId, r.quantity - r.bars);
    }
    if (offcuts.length > 0) {
      await this.d.cutPieces?.createMany(
        offcuts.map((o) => ({
          batchId: `${delivery.id}:${l.id}`,
          productId: l.productId,
          variantId: l.variantId,
          originalLength: roundFeet(o.length),
          originalWidth: o.width ? roundFeet(o.width) : null,
          source: 'ORDER' as const,
          locationId: o.locationId,
          barLocationId: null,
          deliveryId: delivery.id,
          deliveryNumber: delivery.number,
          orderId: delivery.soId,
          orderNumber: so?.number ?? null,
          customerName: so?.customer.name ?? null,
          projectId: so?.projectId ?? null,
          note: null,
          byId: actor.id,
          at,
        })),
      );
    }
  }

  /* ── commands ────────────────────────────────────────────────────────── */

  async create(actor: Actor, body: CreateSoBodyDto, opts: { fromBoq?: boolean } = {}): Promise<SalesOrderDto> {
    if (!opts.fromBoq && this.d.allowStandalone && !(await this.d.allowStandalone()))
      throw AppError.forbidden('Sales quotations are made from a project BOQ. An Admin can allow them to be made by hand in Settings.');
    if (!opts.fromBoq && !body.customer.id) throw customerNeeded();
    const lines = await this.lines(body.lines);
    const so = await this.d.repo.createSo({
      number: await this.d.repo.nextNumber('SO', this.d.now().getFullYear()),
      customer: body.customer,
      projectId: body.projectId,
      source: opts.fromBoq ? 'BOQ' : 'MANUAL',
      deliveryDate: body.deliveryDate,
      note: body.note,
      lines,
      charges: body.charges ?? [],
      createdById: actor.id,
    });
    const dto = await this.one(so);
    await this.d.audit.record({ actor, action: 'sales_order.create', entity: 'sales_order', entityId: so.id, entityLabel: so.number, after: dto });
    return dto;
  }

  async update(actor: Actor, id: string, body: UpdateSoBodyDto): Promise<SalesOrderDto> {
    const before = await this.require(id);
    // An order from before customers were required may stay without one; a linked one keeps a link.
    if (body.customer && !body.customer.id && before.customer.id) throw customerNeeded();
    const patch = {
      ...(body.customer ? { customer: body.customer } : {}),
      // The project a BOQ made it for does not change.
      ...(body.projectId !== undefined && before.source !== 'BOQ' ? { projectId: body.projectId } : {}),
      ...(body.deliveryDate !== undefined ? { deliveryDate: body.deliveryDate } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
      ...(body.lines ? { lines: await this.lines(body.lines, before.lines) } : {}),
      ...(body.charges ? { charges: body.charges } : {}),
    };
    const so = await this.d.repo.updateQuotation(id, patch);
    if (!so) throw AppError.conflict('Only a quotation can be edited. This order is already confirmed.');
    const dto = await this.one(so);
    await this.d.audit.record({ actor, action: 'sales_order.update', entity: 'sales_order', entityId: id, entityLabel: so.number, before: await this.one(before), after: dto });
    return dto;
  }

  async confirm(actor: Actor, id: string): Promise<SalesOrderDto> {
    const so = await this.d.repo.confirmQuotation(id, this.d.now());
    if (!so) {
      await this.require(id);
      throw AppError.conflict('This order is already confirmed or cancelled.');
    }
    const delivery = await this.d.repo.createDelivery({
      number: await this.d.repo.nextNumber('DLV', this.d.now().getFullYear()),
      soId: so.id,
      lines: so.lines.map((l) => ({
        productId: l.productId,
        variantId: l.variantId,
        expected: l.quantity,
        cutLength: l.cutLength ?? null,
        barLength: l.barLength ?? null,
        cutWidth: l.cutWidth ?? null,
        barWidth: l.barWidth ?? null,
      })),
    });
    await this.reserveLines(delivery);
    await this.moved(so.lines.map((l) => l.variantId));
    const dto = await this.one(so);
    await this.d.audit.record({ actor, action: 'sales_order.confirm', entity: 'sales_order', entityId: id, entityLabel: so.number, after: { status: 'CONFIRMED', total: dto.total } });
    return dto;
  }

  async cancel(actor: Actor, id: string): Promise<SalesOrderDto> {
    const so = await this.require(id);
    if (so.status === 'DELIVERED' || so.status === 'CLOSED_SHORT' || so.status === 'CANCELLED') {
      throw AppError.conflict(`This order is already ${so.status === 'CANCELLED' ? 'cancelled' : so.status === 'CLOSED_SHORT' ? 'closed' : 'delivered'}.`);
    }
    if (so.status === 'QUOTATION') await this.d.repo.setSoStatus(id, 'CANCELLED');
    else {
      const freed: string[] = [];
      for (const dl of await this.d.repo.deliveriesOfSo(id)) {
        if (dl.status !== 'READY') continue;
        const was = await this.d.repo.cancelDelivery(dl.id);
        if (was) {
          await this.releaseAll(was);
          freed.push(...was.lines.map((l) => l.variantId));
        }
      }
      await this.recompute(id);
      await this.allocate(freed);
    }
    const after = await this.require(id);
    await this.d.audit.record({ actor, action: 'sales_order.cancel', entity: 'sales_order', entityId: id, entityLabel: so.number, before: { status: so.status }, after: { status: after.status } });
    return this.one(after);
  }

  /** Before the project reaches Dispatch, goods only leave with a reason. */
  private async earlyFor(soId: string, reason: string | undefined, actor?: Actor) {
    const so = await this.d.repo.findSo(soId);
    if (!so?.projectId || !(await this.d.projects?.dispatchPending?.(so.projectId))) return null;
    if (!reason) {
      const [p] = await this.d.projects!.names([so.projectId]);
      throw AppError.conflict(`${p?.name ?? 'This project'} is not at Dispatch yet. Give a reason to deliver anyway.`);
    }
    return { projectId: so.projectId, record: { reason, byId: actor?.id ?? '', at: this.d.now() } };
  }

  async validateDelivery(actor: Actor, deliveryId: string, body: ValidateDeliveryBodyDto): Promise<DeliveryDto> {
    const delivery = await this.d.repo.findDelivery(deliveryId);
    if (!delivery) throw AppError.notFound('Delivery not found.');
    if (delivery.status !== 'READY') throw AppError.conflict('This delivery was already done or cancelled.');
    const byLine = new Map(body.lines.map((l) => [l.lineId, l.quantity]));
    const covered = await this.covered(delivery.lines);
    for (const l of delivery.lines) {
      const q = byLine.get(l.id) ?? 0;
      if (l.cutLength && !Number.isInteger(q)) throw AppError.badRequest('Enter a whole number of pieces.');
      if (q > (covered.get(l.id) ?? 0)) {
        throw AppError.badRequest('You can only send what is set aside. Wait for stock, or send less.');
      }
      const edited = body.lines.find((x) => x.lineId === l.id)?.offcuts;
      if (edited) await this.assertOffcuts(l, q, edited);
    }
    const delivered = delivery.lines.map((l) => ({ lineId: l.id, quantity: byLine.get(l.id) ?? 0 }));
    if (delivered.every((x) => x.quantity === 0)) throw AppError.badRequest('Enter what is going out.');

    const early = await this.earlyFor(delivery.soId, body.earlyReason, actor);
    const claimed = await this.d.repo.claimDelivery(deliveryId, { doneById: actor.id, at: this.d.now(), delivered, early: early?.record ?? null });
    if (!claimed) throw AppError.conflict('This delivery was just validated by someone else.');
    const { before, after } = claimed;

    const freed = new Map<string, number>();
    for (const l of before.lines) {
      let left = byLine.get(l.id) ?? 0;
      if (l.cutLength) {
        await this.deliverCuts(actor, after, l, left, body.requestId, body.lines.find((x) => x.lineId === l.id)?.offcuts);
        if (left > 0) await this.d.repo.addDelivered(before.soId, l.variantId, left, l.cutLength, l.cutWidth ?? null);
        // Its bars are settled already: nothing of it for the release below.
        for (const r of sumByLocation(l.reservations)) freed.set(`${l.id}:${r.locationId}`, 0);
        continue;
      }
      for (const r of sumByLocation(l.reservations)) {
        const take = Math.min(left, r.quantity);
        if (take > 0) {
          await this.d.engine.applyMove({
            productId: l.productId,
            variantId: l.variantId,
            type: 'DELIVERY',
            qty: take,
            fromLocationId: r.locationId,
            toLocationId: null,
            fromReserved: true,
            note: after.number,
            byId: actor.id,
            at: after.doneAt ?? this.d.now(),
            requestId: body.requestId ? `${body.requestId}:${l.id}:${r.locationId}` : undefined,
          });
          left -= take;
        }
        // What was set aside but is not going out now goes back to the shelf.
        freed.set(`${l.id}:${r.locationId}`, r.quantity - take);
      }
      if ((byLine.get(l.id) ?? 0) > 0) await this.d.repo.addDelivered(before.soId, l.variantId, byLine.get(l.id) ?? 0);
    }
    // Cut lines gave their bars and pieces back themselves.
    await this.releaseAll({ ...before, lines: before.lines.filter((l) => !l.cutLength) }, freed);

    const short = after.lines.filter((l) => l.expected - l.delivered > 0);
    if (short.length > 0) {
      const back = await this.d.repo.createDelivery({
        number: await this.d.repo.nextNumber('DLV', this.d.now().getFullYear()),
        soId: after.soId,
        lines: short.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          expected: l.expected - l.delivered,
          cutLength: l.cutLength ?? null,
          barLength: l.barLength ?? null,
          cutWidth: l.cutWidth ?? null,
          barWidth: l.barWidth ?? null,
        })),
      });
      await this.reserveLines(back);
    }
    await this.recompute(after.soId);
    await this.allocate(before.lines.map((l) => l.variantId));
    const [dto] = await this.deliveryDtos([after]);
    await this.d.audit.record({
      actor,
      action: 'delivery.validate',
      entity: 'delivery',
      entityId: after.id,
      entityLabel: after.number,
      after: { lines: dto?.lines.map((l) => ({ code: l.code, expected: l.expected, delivered: l.delivered })), backorder: short.length > 0, ...(early ? { earlyReason: early.record.reason } : {}) },
    });
    if (early) await this.d.projects?.wentEarly?.(actor, early.projectId, { number: after.number, reason: early.record.reason });
    return dto as DeliveryDto;
  }

  async cancelDelivery(actor: Actor, deliveryId: string): Promise<DeliveryDto> {
    const was = await this.d.repo.cancelDelivery(deliveryId);
    if (!was) throw AppError.conflict('Only a delivery that is still waiting can be cancelled.');
    await this.releaseAll(was);
    await this.recompute(was.soId);
    await this.allocate(was.lines.map((l) => l.variantId));
    await this.d.audit.record({ actor, action: 'delivery.cancel', entity: 'delivery', entityId: was.id, entityLabel: was.number });
    return (await this.deliveryDtos([{ ...was, status: 'CANCELLED' }]))[0] as DeliveryDto;
  }

  /* ── queries ─────────────────────────────────────────────────────────── */

  async get(id: string): Promise<SalesOrderDto> {
    return this.one(await this.require(id));
  }
  async list(q: ListSoQueryDto) {
    const { items, total } = await this.d.repo.listSo({ status: q.status, projectId: q.projectId, search: q.search, source: q.source }, q);
    return { items: await this.soDtos(items), total };
  }
  /** Orders whose project's payment is not cleared. Unknown counts as not cleared. */
  private async unclearedSoIds(): Promise<string[]> {
    const orders = await this.d.repo.soProjects();
    if (orders.length === 0) return [];
    const ids = [...new Set(orders.map((o) => o.projectId))];
    const uncleared = new Set((await this.d.projects?.uncleared?.(ids)) ?? ids);
    return orders.filter((o) => uncleared.has(o.projectId)).map((o) => o.id);
  }
  /** For teams that must not learn of a project before it is paid: the delivery reads as missing. */
  async assertCleared(deliveryId: string): Promise<void> {
    const delivery = await this.d.repo.findDelivery(deliveryId);
    if (!delivery || (await this.unclearedSoIds()).includes(delivery.soId))
      throw AppError.notFound('Delivery not found.');
  }
  async getDelivery(id: string): Promise<DeliveryDto> {
    const r = await this.d.repo.findDelivery(id);
    if (!r) throw AppError.notFound('Delivery not found.');
    return (await this.deliveryDtos([r]))[0] as DeliveryDto;
  }
  async projectStatus(actor: { id: string; role: string }, projectId: string): Promise<ProjectOrderStatusDto> {
    if (!(await this.d.projects?.canSee?.(actor, projectId))) throw AppError.notFound('Project not found.');
    const ids = (await this.d.repo.soProjects()).filter((o) => o.projectId === projectId).map((o) => o.id);
    const orders = [];
    for (const id of ids) {
      const so = await this.d.repo.findSo(id);
      if (!so || so.status === 'CANCELLED') continue;
      const deliveries = await this.d.repo.deliveriesOfSo(id);
      const ready = new Map<string, number>();
      const key = (l: { variantId: string; cutLength?: number | null; cutWidth?: number | null }) => `${l.variantId}:${l.cutLength ?? ''}:${l.cutWidth ?? ''}`;
      for (const del of deliveries.filter((x) => x.status === 'READY')) {
        const covered = await this.covered(del.lines);
        for (const l of del.lines) ready.set(key(l), (ready.get(key(l)) ?? 0) + (covered.get(l.id) ?? 0));
      }
      const info = await this.d.products.variantInfo(so.lines.map((l) => l.variantId));
      const names = new Map((await this.d.users.find(deliveries.map((x) => x.early?.byId).filter((x): x is string => !!x))).map((u) => [u.id, u.name]));
      orders.push({
        id: so.id,
        number: so.number,
        status: so.status,
        lines: so.lines.map((l) => {
          const i = info.get(l.variantId);
          return {
            label: `${i?.label ?? 'Unknown product'}${cutNote(l)}`,
            unit: l.cutLength ? 'pieces' : (i?.unit ?? null),
            ordered: l.quantity,
            delivered: l.deliveredQuantity,
            ready: ready.get(key(l)) ?? 0,
          };
        }),
        early: deliveries.flatMap((x) =>
          x.early && x.status === 'DONE'
            ? [{ deliveryNumber: x.number, by: names.get(x.early.byId) ?? 'Someone', at: x.early.at.toISOString(), reason: x.early.reason }]
            : [],
        ),
      });
    }
    // A quotation promises nothing yet, so it cannot be short.
    return { orders, outstanding: orders.some((o) => o.status !== 'QUOTATION' && o.lines.some((l) => l.delivered < l.ordered)) };
  }

  async deliveryFilters(clearedOnly = false) {
    const hidden = new Set(clearedOnly ? await this.unclearedSoIds() : []);
    const orders = new Map((await this.d.repo.orderRefs()).map((r) => [r.id, r]));
    const rows = (await this.d.repo.deliveryIndex()).filter((r) => !hidden.has(r.orderId));
    return filterOptions(this.d, rows.map((r) => {
      const o = orders.get(r.orderId);
      return { partyId: o?.partyId ?? null, partyName: o?.partyName ?? '', projectId: o?.projectId ?? null, variantIds: r.variantIds };
    }));
  }
  async listDeliveries(q: ListDeliveriesQueryDto, clearedOnly = false) {
    const excludeSoIds = clearedOnly ? await this.unclearedSoIds() : undefined;
    const scope = await movementScope(this.d, q, () => this.d.repo.orderRefs());
    const { items, total } = await this.d.repo.listDeliveries({ status: q.status, excludeSoIds, ...scope }, q);
    return { items: await this.deliveryDtos(items), total };
  }
}
