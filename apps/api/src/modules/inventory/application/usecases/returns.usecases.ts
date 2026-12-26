import {type CreateReturnBodyDto, type ListReturnsQueryDto, type ReturnableDto, type ReturnFiltersDto, type ReturnKind, type ReturnOrderDto, type StockReturnDto, sizeAmount} from '@vastu/contracts';
import type { CutPieceRepositoryPort } from '../../domain/cutPiece.entity.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import type { PurchaseRepositoryPort } from '../../domain/purchase.entity.js';
import type { ReturnLine, ReturnRepositoryPort, StockReturn } from '../../domain/return.entity.js';
import type { SalesRepositoryPort } from '../../domain/sales.entity.js';
import type { Actor } from './masters.usecases.js';
import { dayRange, filterOptions, variantsMatching } from './listScope.js';
import { namesOf, type ProjectLookup } from './projectLookup.js';
import type { ProductService, UserNames } from './products.usecases.js';

interface Replacements {
  openReplacement(orderId: string, lines: { productId: string; variantId: string; quantity: number }[]): Promise<{ id: string; number: string }>;
  dropReplacement(actor: Actor, id: string, lines: { variantId: string; quantity: number }[]): Promise<void>;
}

export interface ReturnDeps {
  /** Leftovers already saved against an order. */
  cutPieces?: Pick<CutPieceRepositoryPort, 'ofOrder'> | undefined;
  repo: ReturnRepositoryPort;
  salesRepo: SalesRepositoryPort;
  purchaseRepo: PurchaseRepositoryPort;
  sales: Replacements & { allocate(variantIds: string[]): Promise<void> };
  purchase: Replacements;
  masters: MasterRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  projects?: ProjectLookup | undefined;
}

/** What a return is made against, seen the same way for both kinds. */
interface Order {
  id: string;
  number: string;
  partyId: string | null;
  partyName: string;
  projectId: string | null;
  cancelled: boolean;
  lines: { productId: string; variantId: string }[];
}

/** Quantities are whole or a few decimals; keep the sums from drifting. */
const round = (n: number) => Math.round(n * 1000) / 1000;
const sum = (rows: [string, number][]) => {
  const m = new Map<string, number>();
  for (const [k, n] of rows) m.set(k, round((m.get(k) ?? 0) + n));
  return m;
};

/**
 * Unused material coming back from a customer, and goods going back to a vendor. Always against an
 * order, never more than it shipped. No money changes hands here: the order only shows the return.
 */
export class ReturnService {
  constructor(private readonly d: ReturnDeps) {}

  /* ── reading orders ──────────────────────────────────────────────────── */

  private async order(kind: ReturnKind, id: string): Promise<Order> {
    if (kind === 'CUSTOMER') {
      const so = await this.d.salesRepo.findSo(id);
      if (!so) throw AppError.notFound('Sales order not found.');
      return { id: so.id, number: so.number, partyId: so.customer.id, partyName: so.customer.name, projectId: so.projectId, cancelled: so.status === 'CANCELLED', lines: so.lines };
    }
    const po = await this.d.purchaseRepo.findPo(id);
    if (!po) throw AppError.notFound('Purchase order not found.');
    const vendor = await this.d.masters.find(po.vendorId);
    return { id: po.id, number: po.number, partyId: po.vendorId, partyName: vendor?.name ?? 'Vendor', projectId: po.projectId, cancelled: po.status === 'CANCELLED', lines: po.lines };
  }

  /** What actually moved, from the finished deliveries or receipts, per variant. */
  private async shipped(kind: ReturnKind, orderId: string): Promise<Map<string, number>> {
    if (kind === 'CUSTOMER') {
      const done = (await this.d.salesRepo.deliveriesOfSo(orderId)).filter((x) => x.status === 'DONE');
      // Cut lengths cannot come back as whole bars; their leftovers are cut pieces.
      return sum(done.flatMap((x) => x.lines.filter((l) => !l.cutLength).map((l): [string, number] => [l.variantId, l.delivered])));
    }
    const done = (await this.d.purchaseRepo.receiptsOfPo(orderId)).filter((x) => x.status === 'DONE');
    return sum(done.flatMap((x) => x.lines.map((l): [string, number] => [l.variantId, l.received])));
  }

  private async returned(kind: ReturnKind, orderId: string): Promise<Map<string, number>> {
    const rows = await this.d.repo.ofOrder(kind, orderId);
    return sum(rows.flatMap((r) => r.lines.map((l): [string, number] => [l.variantId, l.quantity])));
  }

  /** Bars of a customer order whose leftover is already back as cut pieces: they cannot also return whole. */
  private async cutBars(kind: ReturnKind, orderId: string): Promise<Map<string, number>> {
    if (kind !== 'CUSTOMER' || !this.d.cutPieces) return new Map();
    const saved = (await this.d.cutPieces.ofOrder(orderId)).filter((p) => p.source !== 'ORDER');
    const info = await this.d.products.variantInfo(saved.map((p) => p.variantId));
    const feet = sum(saved.map((p): [string, number] => [p.variantId, sizeAmount({ length: p.originalLength, width: p.originalWidth })]));
    return new Map([...feet].map(([id, total]) => [id, Math.ceil(total / (sizeAmount({ length: info.get(id)?.cutLength ?? 0, width: info.get(id)?.cutWidth }) || total) - 1e-6)]));
  }

  /** Projects whose payment is not cleared: hidden from teams that must not learn of them yet. */
  private async hidden(projectIds: (string | null)[], clearedOnly: boolean): Promise<Set<string>> {
    const ids = [...new Set(projectIds.filter((x): x is string => !!x))];
    if (!clearedOnly || ids.length === 0) return new Set();
    return new Set((await this.d.projects?.uncleared?.(ids)) ?? ids);
  }

  /** The pick list: orders that shipped something, by number, customer/vendor or project. */
  async orders(kind: ReturnKind, search: string | undefined, clearedOnly = false): Promise<ReturnOrderDto[]> {
    let rows: { id: string; number: string; partyName: string; projectId: string | null }[];
    if (kind === 'CUSTOMER') {
      rows = (await this.d.salesRepo.deliveredOrders(500)).map((o) => ({ id: o.id, number: o.number, partyName: o.customer.name, projectId: o.projectId }));
    } else {
      const orders = await this.d.purchaseRepo.receivedOrders(500);
      const vendors = new Map(
        await Promise.all([...new Set(orders.map((o) => o.vendorId))].map(async (id) => [id, (await this.d.masters.find(id))?.name ?? 'Vendor'] as const)),
      );
      rows = orders.map((o) => ({ id: o.id, number: o.number, partyName: vendors.get(o.vendorId) ?? 'Vendor', projectId: o.projectId }));
    }
    const hidden = await this.hidden(rows.map((r) => r.projectId), clearedOnly);
    const names = await namesOf(this.d.projects, rows.map((r) => r.projectId));
    const q = search?.toLowerCase() ?? '';
    return rows
      .filter((r) => !r.projectId || !hidden.has(r.projectId))
      .map((r) => ({ id: r.id, number: r.number, partyName: r.partyName, projectName: r.projectId ? (names.get(r.projectId) ?? null) : null }))
      .filter((r) => !q || [r.number, r.partyName, r.projectName ?? ''].some((v) => v.toLowerCase().includes(q)))
      .slice(0, 30);
  }

  /** What can still come back from one order, and (for a vendor) where it is kept. */
  async returnable(kind: ReturnKind, orderId: string, clearedOnly = false): Promise<ReturnableDto> {
    const order = await this.order(kind, orderId);
    if (order.projectId && (await this.hidden([order.projectId], clearedOnly)).has(order.projectId)) throw AppError.notFound('Order not found.');
    const [shipped, returned, cut] = await Promise.all([this.shipped(kind, orderId), this.returned(kind, orderId), this.cutBars(kind, orderId)]);
    const variantIds = [...shipped.keys()].filter((id) => (shipped.get(id) ?? 0) > 0);
    const info = await this.d.products.variantInfo(variantIds);
    const quants = kind === 'VENDOR' ? await this.d.engine.quants(variantIds) : [];
    const names = new Map(
      await Promise.all([...new Set(quants.map((q) => q.locationId))].map(async (id) => [id, await this.d.products.locationName(id)] as const)),
    );
    const project = order.projectId ? (await namesOf(this.d.projects, [order.projectId])).get(order.projectId) : undefined;
    return {
      kind,
      id: order.id,
      number: order.number,
      partyName: order.partyName,
      projectName: project ?? null,
      lines: variantIds.map((variantId) => {
        const i = info.get(variantId);
        const out = shipped.get(variantId) ?? 0;
        const back = returned.get(variantId) ?? 0;
        return {
          variantId,
          code: i?.code ?? '?',
          label: i?.label ?? 'Unknown product',
          unit: i?.unit ?? null,
          packSize: i?.packSize ?? null,
          packName: i?.packName ?? null,
          shipped: out,
          returned: back,
          returnable: Math.max(0, round(out - back - (cut.get(variantId) ?? 0))),
          racks: quants
            .filter((q) => q.variantId === variantId && q.qty - q.reserved > 0)
            .map((q) => ({ locationId: q.locationId, name: names.get(q.locationId) ?? '?', free: round(q.qty - q.reserved) })),
        };
      }),
    };
  }

  /* ── commands ────────────────────────────────────────────────────────── */

  private async locked<T>(key: string, run: () => Promise<T>): Promise<T> {
    if (!(await this.d.repo.lock(key))) throw AppError.conflict('Someone else is returning against this order right now. Try again.');
    try {
      return await run();
    } finally {
      await this.d.repo.unlock(key);
    }
  }

  /** The stock moves of a return, or (reversed) of cancelling it. Undoes what it did if one line fails. */
  private async move(actor: Actor, kind: ReturnKind, lines: ReturnLine[], note: string, reverse: boolean): Promise<void> {
    const type = kind === 'CUSTOMER' ? 'CUSTOMER_RETURN' : 'VENDOR_RETURN';
    // A customer return adds stock and a vendor return takes it; cancelling does the opposite.
    const adds = (kind === 'CUSTOMER') !== reverse;
    const done: { line: ReturnLine; qty: number }[] = [];
    const apply = (l: ReturnLine, qty: number, into: boolean, text: string) =>
      this.d.engine.applyMove({
        productId: l.productId,
        variantId: l.variantId,
        type,
        qty,
        fromLocationId: into ? null : l.locationId,
        toLocationId: into ? l.locationId : null,
        note: text,
        byId: actor.id,
        at: this.d.now(),
      });
    for (const line of lines) {
      const qty = round(line.quantity - line.damaged);
      if (qty <= 0) continue;
      const out = await apply(line, qty, adds, note);
      if (!out.ok) {
        for (const x of done) await apply(x.line, x.qty, !adds, `Undone: ${note} could not finish`);
        const code = (await this.d.products.variantInfo([line.variantId])).get(line.variantId)?.code ?? 'this product';
        throw AppError.conflict(`Only ${out.reason === 'INSUFFICIENT' ? (out.available ?? 0) : 0} of ${code} is free in that location.`);
      }
      done.push({ line, qty });
    }
  }

  async create(actor: Actor, body: CreateReturnBodyDto, clearedOnly = false): Promise<StockReturnDto> {
    const made = await this.locked(`${body.kind}:${body.orderId}`, async () => {
      if (body.requestId) {
        const seen = await this.d.repo.findByRequest(body.requestId);
        if (seen) return { record: seen, fresh: false };
      }
      const order = await this.order(body.kind, body.orderId);
      if (order.projectId && (await this.hidden([order.projectId], clearedOnly)).has(order.projectId)) throw AppError.notFound('Order not found.');
      if (body.expectReplacement && order.cancelled) throw AppError.conflict('This order is cancelled, so no replacement can be expected on it.');
      const [shipped, returned, cut] = await Promise.all([this.shipped(body.kind, order.id), this.returned(body.kind, order.id), this.cutBars(body.kind, order.id)]);
      const info = await this.d.products.variantInfo(body.lines.map((l) => l.variantId));

      const seen = new Set<string>();
      const lines: ReturnLine[] = [];
      for (const l of body.lines) {
        const code = info.get(l.variantId)?.code ?? 'This product';
        const key = `${l.variantId}:${l.locationId ?? ''}`;
        if (seen.has(key)) throw AppError.badRequest(`${code} is listed twice for the same location.`);
        seen.add(key);
        const damaged = body.kind === 'CUSTOMER' ? l.damaged : 0;
        if (damaged > l.quantity) throw AppError.badRequest(`${code}: more marked damaged than returned.`);
        const productId = order.lines.find((x) => x.variantId === l.variantId)?.productId ?? info.get(l.variantId)?.productId;
        if (!productId) throw AppError.badRequest('A product in this return is missing.');
        if (l.quantity > damaged) {
          const loc = l.locationId ? await this.d.masters.find(l.locationId) : null;
          if (!loc || loc.kind !== 'location' || loc.archived) throw AppError.badRequest(`${code}: pick an active location.`);
        }
        lines.push({ productId, variantId: l.variantId, quantity: l.quantity, damaged, locationId: l.quantity > damaged ? l.locationId : null });
      }
      for (const [variantId, q] of sum(lines.map((l): [string, number] => [l.variantId, l.quantity]))) {
        const left = round((shipped.get(variantId) ?? 0) - (returned.get(variantId) ?? 0) - (cut.get(variantId) ?? 0));
        if (q > left) {
          throw AppError.badRequest(`Only ${Math.max(0, left)} of ${info.get(variantId)?.code ?? 'this product'} can still be returned on ${order.number}.`);
        }
      }

      const at = this.d.now();
      const number = await this.d.purchaseRepo.nextNumber(body.kind === 'CUSTOMER' ? 'CRET' : 'VRET', at.getFullYear());
      await this.move(actor, body.kind, lines, number, false);
      let record: StockReturn;
      try {
        record = await this.d.repo.create({
          number,
          kind: body.kind,
          orderId: order.id,
          orderNumber: order.number,
          partyId: order.partyId,
          partyName: order.partyName,
          projectId: order.projectId,
          lines,
          reason: body.reason || null,
          requestId: body.requestId ?? null,
          byId: actor.id,
          at,
        });
      } catch (err) {
        await this.move(actor, body.kind, lines, number, true);
        throw err;
      }
      if (body.expectReplacement) {
        const side = body.kind === 'CUSTOMER' ? this.d.sales : this.d.purchase;
        const replacement = await side.openReplacement(order.id, lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity })));
        await this.d.repo.setReplacement(record.id, replacement);
        record = { ...record, replacementId: replacement.id, replacementNumber: replacement.number };
      }
      return { record, fresh: true };
    });

    const dto = await this.one(made.record);
    if (made.fresh) {
      await this.d.audit.record({ actor, action: 'stock_return.create', entity: 'stock_return', entityId: dto.id, entityLabel: dto.number, after: this.auditView(dto) });
      // Stock that came back goes to waiting deliveries first.
      if (dto.kind === 'CUSTOMER') await this.d.sales.allocate(made.record.lines.map((l) => l.variantId));
    }
    return dto;
  }

  async kindOf(id: string): Promise<ReturnKind> {
    const r = await this.d.repo.find(id);
    if (!r) throw AppError.notFound('Return not found.');
    return r.kind;
  }

  /** A wrong entry: the stock goes back to where it was, and the entry stays in the list as cancelled. */
  async cancel(actor: Actor, id: string, clearedOnly = false): Promise<StockReturnDto> {
    const current = await this.d.repo.find(id);
    if (!current || (current.projectId && (await this.hidden([current.projectId], clearedOnly)).has(current.projectId))) {
      throw AppError.notFound('Return not found.');
    }
    const record = await this.locked(`${current.kind}:${current.orderId}`, async () => {
      const claimed = await this.d.repo.claimCancel(id, actor.id, this.d.now());
      if (!claimed) throw AppError.conflict('This return is already cancelled.');
      const side = claimed.kind === 'CUSTOMER' ? this.d.sales : this.d.purchase;
      const lines = claimed.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity }));
      try {
        // The replacement goes first: it may be holding the very pieces that have to come off the shelf.
        if (claimed.replacementId) await side.dropReplacement(actor, claimed.replacementId, lines);
        try {
          await this.move(actor, claimed.kind, claimed.lines, `Cancelled ${claimed.number}`, true);
        } catch (err) {
          if (claimed.replacementId) await this.d.repo.setReplacement(id, await side.openReplacement(claimed.orderId, lines));
          throw err;
        }
      } catch (err) {
        await this.d.repo.undoCancel(id);
        throw err;
      }
      return claimed;
    });
    const dto = await this.one(record);
    await this.d.audit.record({ actor, action: 'stock_return.cancel', entity: 'stock_return', entityId: dto.id, entityLabel: dto.number, before: { status: 'DONE' }, after: this.auditView(dto) });
    // Stock put back by cancelling a vendor return may fill a waiting delivery.
    if (record.kind === 'VENDOR') await this.d.sales.allocate(record.lines.map((l) => l.variantId));
    return dto;
  }

  private auditView(r: StockReturnDto) {
    return {
      kind: r.kind,
      status: r.status,
      order: r.orderNumber,
      party: r.partyName,
      project: r.projectName,
      reason: r.reason,
      replacement: r.replacementNumber,
      lines: r.lines.map((l) => ({ code: l.code, quantity: l.quantity, damaged: l.damaged, location: l.location })),
    };
  }

  /* ── queries ─────────────────────────────────────────────────────────── */

  private async dtos(items: StockReturn[]): Promise<StockReturnDto[]> {
    const lines = items.flatMap((r) => r.lines);
    const info = await this.d.products.variantInfo(lines.map((l) => l.variantId));
    const locations = new Map(
      await Promise.all(
        [...new Set(lines.map((l) => l.locationId).filter((x): x is string => !!x))].map(async (id) => [id, await this.d.products.locationName(id)] as const),
      ),
    );
    const userIds = items.flatMap((r) => [r.byId, r.cancelledById]).filter((x): x is string => !!x);
    const users = new Map((await this.d.users.find([...new Set(userIds)])).map((u) => [u.id, u.name]));
    const projects = await namesOf(this.d.projects, items.map((r) => r.projectId));
    const who = (id: string | null) => (id ? { id, name: users.get(id) ?? 'Staff' } : null);
    return items.map((r) => ({
      id: r.id,
      number: r.number,
      kind: r.kind,
      status: r.status,
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      partyId: r.partyId,
      partyName: r.partyName,
      projectId: r.projectId,
      projectName: r.projectId ? (projects.get(r.projectId) ?? null) : null,
      lines: r.lines.map((l) => ({
        variantId: l.variantId,
        code: info.get(l.variantId)?.code ?? '?',
        label: info.get(l.variantId)?.label ?? 'Unknown product',
        unit: info.get(l.variantId)?.unit ?? null,
        quantity: l.quantity,
        damaged: l.damaged,
        location: l.locationId ? (locations.get(l.locationId) ?? null) : null,
      })),
      reason: r.reason,
      replacementNumber: r.replacementNumber,
      by: who(r.byId),
      at: r.at.toISOString(),
      cancelledBy: who(r.cancelledById),
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
    }));
  }

  private async one(r: StockReturn): Promise<StockReturnDto> {
    return (await this.dtos([r]))[0] as StockReturnDto;
  }

  async list(q: ListReturnsQueryDto, clearedOnly = false) {
    const excludeProjectIds = clearedOnly
      ? [...(await this.hidden([...(await this.d.repo.all('CUSTOMER')), ...(await this.d.repo.all('VENDOR'))].map((r) => r.projectId), true))]
      : undefined;
    let match: { text: string; variantIds: string[]; projectIds: string[] } | undefined;
    if (q.search) {
      const text = q.search.toLowerCase();
      const projects = await namesOf(this.d.projects, (await this.d.repo.all(q.kind ?? 'CUSTOMER')).map((r) => r.projectId));
      match = {
        text: q.search,
        variantIds: await variantsMatching(this.d.products, q.search),
        projectIds: [...projects].filter(([, name]) => name.toLowerCase().includes(text)).map(([id]) => id),
      };
    }
    const { items, total } = await this.d.repo.list(
      {
        kind: q.kind,
        orderId: q.orderId,
        partyId: q.partyId,
        projectId: q.projectId,
        variantId: q.variantId,
        ...dayRange(q.from, q.to),
        match,
        excludeProjectIds,
      },
      q,
    );
    return { items: await this.dtos(items), total };
  }

  async filters(kind: ReturnKind, clearedOnly = false): Promise<ReturnFiltersDto> {
    const all = await this.d.repo.all(kind);
    const hidden = await this.hidden(all.map((r) => r.projectId), clearedOnly);
    const rows = all.filter((r) => !r.projectId || !hidden.has(r.projectId));
    return filterOptions(this.d, rows.map((r) => ({ partyId: r.partyId, partyName: r.partyName, projectId: r.projectId, variantIds: r.lines.map((l) => l.variantId) })));
  }
}
