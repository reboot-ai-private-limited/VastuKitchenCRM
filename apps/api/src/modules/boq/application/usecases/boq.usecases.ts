import {
  boqStatusOf,
  type BoqDto,
  type BoqLineDto,
  type CreatePoBodyDto,
  type SaveBoqBodyDto, formatSize} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { ORDER_ROLES, type BoqLineRecord } from '../../domain/boq.entity.js';
import type {
  BoqActor,
  BoqCustomersPort,
  BoqInventoryPort,
  BoqProjectsPort,
  BoqRepositoryPort,
  BoqTodosPort,
} from '../../domain/ports.js';

export interface BoqDeps {
  repo: BoqRepositoryPort;
  projects: BoqProjectsPort;
  todos: BoqTodosPort;
  customers: BoqCustomersPort;
  inventory: BoqInventoryPort;
  /** Something that depends on stock may have changed for this project. */
  /** The audit log; never throws. */
  audit?: { record(input: { actor: { id: string; role: string }; action: string; entity: string; entityId: string; entityLabel: string; after?: unknown }): Promise<void> };
  onChanged?: (projectId: string) => Promise<void>;
  now?: () => Date;
}

/** Reads and writes a project's BOQ and turns it into orders. */
export class BoqService {
  constructor(private readonly d: BoqDeps) {}
  private now = () => (this.d.now ?? (() => new Date()))();

  async lineCount(projectId: string): Promise<number> {
    return (await this.d.repo.get(projectId)).lines.length;
  }

  async gateLines(projectId: string) {
    const boq = await this.d.repo.get(projectId);
    const stocks = new Map(
      (await this.d.inventory.stocks(boq.lines.map((l) => l.variantId))).map((s) => [
        s.variantId,
        s,
      ]),
    );
    return boq.lines.map((l) => ({
      variantId: l.variantId,
      cutLength: l.cutLength ?? null,
      cutWidth: l.cutWidth ?? null,
      label: `${stocks.get(l.variantId)?.label ?? 'Product'}${l.cutLength ? ` · cut ${formatSize({ length: l.cutLength, width: l.cutWidth })}` : ''}`,
      unit: l.cutLength ? 'pieces' : (stocks.get(l.variantId)?.unit ?? null),
      quantity: l.quantity,
    }));
  }

  /** Every product of the project is ready: its delivery is reserved, or (with no order yet) it is in free stock. */
  async materialReady(projectId: string): Promise<boolean | null> {
    const boq = await this.d.repo.get(projectId);
    if (boq.lines.length === 0) return null;
    if (!(await this.d.todos.boqTodo(projectId))?.completed) return false;
    const so = boq.orders?.salesOrderId ? await this.d.inventory.salesOrder(boq.orders.salesOrderId) : null;
    if (so && so.status !== 'CANCELLED') {
      if (so.status === 'QUOTATION') return false;
      const live = so.deliveries.filter((x) => x.status !== 'CANCELLED');
      return live.length > 0 && live.every((x) => x.status === 'DONE' || x.availability === 'READY');
    }
    const stocks = new Map((await this.d.inventory.stocks(boq.lines.map((l) => l.variantId))).map((s) => [s.variantId, s]));
    const plans = await this.plans(boq.lines);
    const need = new Map<string, number>();
    boq.lines.forEach((l, i) => need.set(l.variantId, (need.get(l.variantId) ?? 0) + (l.cutLength ? (plans.get(i)?.bars ?? l.quantity) : l.quantity)));
    return [...need].every(([variantId, n]) => (stocks.get(variantId)?.free ?? 0) >= n);
  }

  async onStockMoved(variantIds: string[]): Promise<void> {
    for (const projectId of await this.d.repo.projectsWith(variantIds)) await this.d.onChanged?.(projectId);
  }

  async projectName(actor: BoqActor, projectId: string): Promise<string> {
    return (await this.d.projects.access(actor, projectId)).name;
  }

  async get(actor: BoqActor, projectId: string): Promise<BoqDto> {
    const access = await this.d.projects.access(actor, projectId);
    const boq = await this.d.repo.get(projectId);
    const todo = await this.d.todos.boqTodo(projectId);
    const locked = todo?.completed ?? false;

    const stocks = new Map((await this.d.inventory.stocks(boq.lines.map((l) => l.variantId))).map((s) => [s.variantId, s]));
    const plans = await this.plans(boq.lines);
    // Lines of the same product share its free and incoming stock, one after the other.
    const free = new Map([...stocks].map(([id, s]) => [id, Math.max(0, s.free)]));
    const coming = new Map([...stocks].map(([id, s]) => [id, s.incoming]));
    const take = (pool: Map<string, number>, id: string, want: number) => {
      const got = Math.min(want, pool.get(id) ?? 0);
      pool.set(id, (pool.get(id) ?? 0) - got);
      return got;
    };
    const lines: BoqLineDto[] = boq.lines.flatMap((l, i) => {
      const s = stocks.get(l.variantId);
      if (!s) return [];
      const plan = l.cutLength ? (plans.get(i) ?? { bars: l.quantity, fromPieces: 0 }) : null;
      // Stock units this line takes: the quantity, or the bars its pieces are cut from.
      const need = plan ? plan.bars : l.quantity;
      const status = need === 0 ? 'AVAILABLE' : boqStatusOf(need, free.get(l.variantId) ?? 0);
      const inStock = take(free, l.variantId, need);
      const ordered = take(coming, l.variantId, need - inStock);
      return [
        {
          variantId: l.variantId,
          productId: s.productId,
          code: s.code,
          label: s.label,
          unit: s.unit,
          group: l.group,
          quantity: l.quantity,
          cutLength: l.cutLength ?? null,
          barLength: s.barLength ?? null,
          cutWidth: l.cutWidth ?? null,
          barWidth: s.barWidth ?? null,
          bars: plan?.bars ?? null,
          fromPieces: plan?.fromPieces ?? null,
          discountPercent: l.discountPercent,
          freeQuantity: l.freeQuantity,
          note: l.note,
          onHand: s.onHand,
          free: s.free,
          incoming: s.incoming,
          status,
          shortfall: need - inStock - ordered,
          vendorId: s.vendorId,
          vendorName: s.vendorName,
          salePrice: s.salePrice,
          costPrice: s.costPrice,
        },
      ];
    });

    const orders = boq.orders
      ? {
          salesOrder: await this.salesRef(boq.orders.salesOrderId),
          purchaseOrders: (
            await Promise.all(boq.orders.purchaseOrderIds.map((id) => this.d.inventory.purchaseOrder(id)))
          ).flatMap((p) => (p ? [{ id: p.id, number: p.number, status: p.status, vendorName: p.vendor.name }] : [])),
          createdAt: boq.orders.createdAt.toISOString(),
        }
      : null;

    return {
      projectId,
      lines,
      locked,
      canEdit: !locked && !!todo && (actor.role === 'ADMIN' || access.isMember),
      canOrder: lines.length > 0 && (ORDER_ROLES as readonly string[]).includes(actor.role),
      orders,
      withoutVendor: lines.filter((l) => l.shortfall > 0 && !l.vendorId).map((l) => l.label),
    };
  }

  /** What leftovers and bars each cut-length line needs, by its place in the list. */
  private async plans(lines: BoqLineRecord[]) {
    const cuts = lines.map((l, i) => ({ l, i })).filter((x) => x.l.cutLength);
    if (cuts.length === 0 || !this.d.inventory.planCutLengths) return new Map<number, { bars: number; fromPieces: number }>();
    const plans = await this.d.inventory.planCutLengths(
      cuts.map((x) => ({ variantId: x.l.variantId, length: x.l.cutLength as number, width: x.l.cutWidth ?? null, count: x.l.quantity })),
    );
    return new Map(cuts.map((x, k) => [x.i, plans[k] as { bars: number; fromPieces: number }]));
  }

  async search(actor: BoqActor, projectId: string, search: string | undefined, limit: number) {
    await this.d.projects.access(actor, projectId);
    return this.d.inventory.search(search, limit);
  }

  async save(actor: BoqActor, projectId: string, body: SaveBoqBodyDto): Promise<BoqDto> {
    const access = await this.d.projects.access(actor, projectId);
    const todo = await this.d.todos.boqTodo(projectId);
    if (!todo) throw AppError.conflict('This project’s to-do list has no BOQ step.');
    if (actor.role !== 'ADMIN' && !access.isMember) throw AppError.forbidden('Only people on the project can change its BOQ.');
    if (todo.completed) throw AppError.conflict('The BOQ is marked done. Reopen its to-do to change it.');

    // A screen that does not send cut lengths (the phone app) keeps the saved ones, in order per product.
    const spare = (await this.d.repo.get(projectId)).lines.map((l) => ({ ...l }));
    const sized: { variantId: string; cutLength: number | null; cutWidth: number | null }[] = [];
    for (const l of body.lines) {
      const at = spare.findIndex((x) => x.variantId === l.variantId);
      const [was] = at >= 0 ? spare.splice(at, 1) : [];
      const cutLength = l.cutLength !== undefined ? l.cutLength : (was?.cutLength ?? null);
      if (!cutLength) {
        sized.push({ variantId: l.variantId, cutLength: null, cutWidth: null });
        continue;
      }
      if (!Number.isInteger(l.quantity) || !Number.isInteger(l.freeQuantity)) throw AppError.badRequest('Enter a whole number of pieces.');
      // The nearest size that is long enough: it is what gets cut, and what the price is.
      const cutWidth = l.cutWidth !== undefined ? l.cutWidth : (was?.cutWidth ?? null);
      const size = await this.d.inventory.nearestSize?.(l.variantId, cutLength, cutWidth);
      if (!size) throw AppError.badRequest(`No size of this product can be cut to ${formatSize({ length: cutLength, width: cutWidth })}.`);
      // A bar has no width, whatever was sent.
      sized.push({ variantId: size.variantId, cutLength, cutWidth: size.barWidth ? cutWidth : null });
    }
    if (new Set(sized.map((x) => `${x.variantId}:${x.cutLength ?? ''}:${x.cutWidth ?? ''}`)).size !== sized.length)
      throw AppError.badRequest('A product appears twice. Combine its quantity.');

    const known = new Set((await this.d.inventory.stocks(sized.map((l) => l.variantId))).filter((s) => !s.archived).map((s) => s.variantId));
    const missing = sized.find((l) => !known.has(l.variantId));
    if (missing) throw AppError.badRequest('One of the products is not in the catalog any more.');

    const lines: BoqLineRecord[] = body.lines.map((l, i) => ({
      variantId: sized[i]!.variantId,
      cutLength: sized[i]!.cutLength,
      cutWidth: sized[i]!.cutWidth,
      group: l.group,
      quantity: l.quantity,
      discountPercent: l.discountPercent,
      freeQuantity: l.freeQuantity,
      note: l.note,
    }));
    await this.d.repo.saveLines(projectId, lines, actor.id, this.now());
    await this.d.audit?.record({ actor, action: 'boq.save', entity: 'boq', entityId: projectId, entityLabel: access.name, after: { lines: lines.length } });
    return this.get(actor, projectId);
  }

  /**
   * One sales quotation for the customer with every line, and one purchase quotation per preferred
   * vendor for what is short. Nothing is confirmed.
   */
  async createOrders(actor: BoqActor, projectId: string): Promise<BoqDto> {
    if (!(ORDER_ROLES as readonly string[]).includes(actor.role))
      throw AppError.forbidden('Only the Admin, Office and Estimation can make the orders.');
    const access = await this.d.projects.access(actor, projectId);
    let view = await this.get(actor, projectId);
    // Cancelled in Inventory: the BOQ may make fresh ones.
    if (view.orders?.salesOrder?.status === 'CANCELLED') {
      await this.d.repo.clearOrders(projectId);
      view = await this.get(actor, projectId);
    }
    if (view.lines.length === 0) throw AppError.conflict('Add products to the BOQ first.');
    if (view.orders) throw AppError.conflict('The orders are already made. Cancel the sales order in Inventory to make them again.');
    if (view.withoutVendor.length > 0)
      throw AppError.conflict(`Pick a vendor on the product first: ${view.withoutVendor.join(', ')}.`);

    const customer = await this.d.customers.customer(actor, access.customerId);
    const so = await this.d.inventory.createSalesQuotation(actor, {
      customer: { id: customer.id, name: customer.name, phone: customer.phone, address: null },
      projectId,
      deliveryDate: null,
      note: `BOQ of ${access.name}`,
      // What is given free is its own line at price 0, after the priced one.
      lines: view.lines.flatMap((l) => [
        ...(l.quantity - l.freeQuantity > 0
          ? [{ variantId: l.variantId, cutLength: l.cutLength, cutWidth: l.cutWidth ?? null, quantity: l.quantity - l.freeQuantity, freeQuantity: 0, unitPrice: l.salePrice ?? 0, discountPercent: l.discountPercent }]
          : []),
        ...(l.freeQuantity > 0
          ? [{ variantId: l.variantId, cutLength: l.cutLength, cutWidth: l.cutWidth ?? null, quantity: l.freeQuantity, freeQuantity: 0, unitPrice: 0, discountPercent: 0 }]
          : []),
      ]),
    });

    const byVendor = new Map<string, BoqLineDto[]>();
    for (const l of view.lines.filter((x) => x.shortfall > 0)) {
      byVendor.set(l.vendorId!, [...(byVendor.get(l.vendorId!) ?? []), l]);
    }
    const poIds: string[] = [];
    for (const [vendorId, ls] of byVendor) {
      const body: CreatePoBodyDto = {
        vendorId,
        expectedDate: null,
        note: `For ${access.name}`,
        salesOrderId: so.id,
        customer: { id: customer.id, name: customer.name, phone: customer.phone },
        projectId,
        // Whole units only: cut lines of one size are bought together.
        lines: [...new Set(ls.map((l) => l.variantId))].map((variantId) => {
          const same = ls.filter((x) => x.variantId === variantId);
          return { variantId, quantity: same.reduce((n, x) => n + x.shortfall, 0), unitPrice: same[0]!.costPrice ?? 0 };
        }),
      };
      poIds.push((await this.d.inventory.createPurchaseQuotation(actor, body)).id);
    }

    const saved = await this.d.repo.saveOrders(projectId, { salesOrderId: so.id, purchaseOrderIds: poIds, createdAt: this.now() });
    if (!saved) throw AppError.conflict('Someone just made the orders.');
    await this.d.audit?.record({ actor, action: 'boq.orders', entity: 'boq', entityId: projectId, entityLabel: access.name, after: { salesOrder: so.number, purchaseOrders: poIds.length } });
    return this.get(actor, projectId);
  }

  private async salesRef(id: string | null) {
    if (!id) return null;
    const so = await this.d.inventory.salesOrder(id);
    return so ? { id: so.id, number: so.number, status: so.status } : null;
  }
}
