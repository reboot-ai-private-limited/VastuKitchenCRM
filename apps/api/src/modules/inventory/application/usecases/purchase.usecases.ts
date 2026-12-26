import { entryFor, unitNote } from './lineUnits.js';
import { chargeTotals, orderLineTotals, type CreatePoBodyDto, type ListPoQueryDto, type ListReceiptsQueryDto, type PoStatus, type PurchaseOrderDto, type ReceiptDto, type VendorOverviewDto, type VendorPriceDto, type UpdatePoBodyDto, type ValidateReceiptBodyDto, type UnitChoice } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import type {
  NewPoLine,
  PurchaseOrder,
  PurchaseRepositoryPort,
  Receipt,
} from '../../domain/purchase.entity.js';
import { filterOptions, movementScope } from './listScope.js';
import type { Actor } from './masters.usecases.js';
import type { ProjectLookup } from './projectLookup.js';
import { namesOf } from './projectLookup.js';
import type { ProductService, UserNames, VariantInfo } from './products.usecases.js';

export interface PurchaseDeps {
  repo: PurchaseRepositoryPort;
  masters: MasterRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  /** Project names and owners, for orders tied to one. */
  projects?: ProjectLookup | undefined;
  /** May a quotation be made by hand (not from a project BOQ)? Asked each time, so the setting applies at once. */
  allowStandalone?: (() => Promise<boolean>) | undefined;
  /** Goods bought for a customer's order may go straight to them (wired to the sales side). */
  direct?: {
    describe(soId: string): Promise<{ number: string; customerName: string; projectId: string | null; open: boolean; beforeDispatch?: boolean } | null>;
    check(soId: string, lines: { variantId: string; quantity: number }[], earlyReason?: string): Promise<void>;
    locationId(): Promise<string>;
    deliver(
      actor: Actor,
      soId: string,
      lines: { productId: string; variantId: string; quantity: number }[],
      note: string,
      fromLocationId: string,
      earlyReason?: string,
    ): Promise<void>;
  } | undefined;
  /** New stock arrived for these variants: waiting deliveries may now be filled. */
  onStockArrived?: ((variantIds: string[]) => Promise<void>) | undefined;
}

/** A saved line keeps what its price was for; a new one takes the product's. */
function kept(
  was: { quantity: number; per?: number | undefined; perName?: string | null | undefined; entry?: UnitChoice | null | undefined } | undefined,
  i: { per: number; perName: string | null; choices: UnitChoice[] },
  l: { quantity: number; entry?: UnitChoice | null | undefined },
) {
  return { per: was?.per ?? i.per, perName: was ? (was.perName ?? null) : i.perName, entry: entryFor(l.entry, was, l.quantity, i.choices) };
}

export class PurchaseService {
  constructor(private readonly d: PurchaseDeps) {}

  /* ── shaping ─────────────────────────────────────────────────────────── */

  async poDtos(orders: PurchaseOrder[]): Promise<PurchaseOrderDto[]> {
    const info = await this.d.products.variantInfo(orders.flatMap((o) => o.lines.map((l) => l.variantId)));
    const vendors = new Map(
      await Promise.all(
        [...new Set(orders.map((o) => o.vendorId))].map(async (id) => [id, await this.d.masters.find(id)] as const),
      ),
    );
    const names = new Map(
      (await this.d.users.find([...new Set(orders.map((o) => o.createdById).filter((x): x is string => !!x))])).map(
        (u) => [u.id, u.name],
      ),
    );
    const projects = await namesOf(this.d.projects, orders.map((o) => o.projectId));
    return Promise.all(
      orders.map(async (o) => {
        const target = o.salesOrderId && this.d.direct ? await this.d.direct.describe(o.salesOrderId) : null;
        const lines = o.lines.map((l) => {
          const i = info.get(l.variantId);
          const t = orderLineTotals(l.quantity, l.unitPrice, l.gstPercent, l.per ?? 1);
          return {
            id: l.id,
            productId: l.productId,
            variantId: l.variantId,
            code: i?.code ?? '?',
            label: `${i?.label ?? 'Unknown product'}${unitNote(l, i?.unit)}`,
            per: l.per ?? 1,
            perName: l.perName ?? null,
            choices: i?.choices ?? [],
            entry: l.entry ?? null,
            unit: i?.unit ?? null,
            quantity: l.quantity,
            receivedQuantity: l.receivedQuantity,
            unitPrice: l.unitPrice,
            gstPercent: l.gstPercent,
            amount: t.amount,
            tax: t.tax,
            total: t.total,
          };
        });
        const v = vendors.get(o.vendorId);
        return {
          id: o.id,
          number: o.number,
          status: o.status,
          vendor: { id: o.vendorId, name: v?.name ?? 'Unknown vendor', gstin: v?.gstin ?? null, address: v?.address ?? null },
          expectedDate: o.expectedDate,
          note: o.note,
          source: o.source,
          customer: o.customer,
          projectId: o.projectId,
          projectName: o.projectId ? (projects.get(o.projectId) ?? null) : null,
          lines,
          charges: o.charges.map((c) => ({ ...c, ...chargeTotals([c]) })),
          subtotal: lines.reduce((n, l) => n + l.amount, 0),
          chargesAmount: chargeTotals(o.charges).amount,
          taxAmount: lines.reduce((n, l) => n + l.tax, 0) + chargeTotals(o.charges).tax,
          total: lines.reduce((n, l) => n + l.total, 0) + chargeTotals(o.charges).total,
          ...(() => {
            const got = o.lines.map((l) => orderLineTotals(l.receivedQuantity, l.unitPrice, l.gstPercent, l.per ?? 1));
            const extra = chargeTotals(o.lines.some((l) => l.receivedQuantity > 0) ? o.charges : []);
            return {
              receivedSubtotal: got.reduce((n, t) => n + t.amount, 0),
              receivedChargesAmount: extra.amount,
              receivedTaxAmount: got.reduce((n, t) => n + t.tax, 0) + extra.tax,
              receivedTotal: got.reduce((n, t) => n + t.total, 0) + extra.total,
            };
          })(),
          directTo:
            o.salesOrderId && target
              ? { salesOrderId: o.salesOrderId, salesOrderNumber: target.number, customerName: target.customerName, projectId: target.projectId }
              : null,
          receipts: (await this.d.repo.receiptsOfPo(o.id)).map((r) => ({ id: r.id, number: r.number, status: r.status })),
          createdBy: o.createdById ? { id: o.createdById, name: names.get(o.createdById) ?? 'Staff' } : null,
          createdAt: o.createdAt.toISOString(),
          confirmedAt: o.confirmedAt?.toISOString() ?? null,
        };
      }),
    );
  }

  private async locationLabel(id: string): Promise<string> {
    const name = await this.d.products.locationName(id);
    return name.endsWith('Direct to site') ? 'Straight to the customer' : name;
  }

  async receiptDtos(receipts: Receipt[]): Promise<ReceiptDto[]> {
    const orders = new Map(
      await Promise.all(
        [...new Set(receipts.map((r) => r.poId))].map(async (id) => [id, await this.d.repo.findPo(id)] as const),
      ),
    );
    const info = await this.d.products.variantInfo(receipts.flatMap((r) => r.lines.map((l) => l.variantId)));
    const names = new Map(
      (await this.d.users.find([...new Set(receipts.map((r) => r.doneById).filter((x): x is string => !!x))])).map(
        (u) => [u.id, u.name],
      ),
    );
    return Promise.all(
      receipts.map(async (r) => {
        const po = orders.get(r.poId);
        const vendor = po ? await this.d.masters.find(po.vendorId) : null;
        const target = po?.salesOrderId && this.d.direct ? await this.d.direct.describe(po.salesOrderId) : null;
        return {
          id: r.id,
          number: r.number,
          status: r.status,
          purchaseOrderId: r.poId,
          purchaseOrderNumber: po?.number ?? '?',
          vendorName: vendor?.name ?? null,
          directTo: target?.open && r.status === 'READY' ? { salesOrderNumber: target.number, customerName: target.customerName, beforeDispatch: !!target.beforeDispatch } : null,
          lines: r.lines.map((l) => {
            const i: VariantInfo | undefined = info.get(l.variantId);
            return {
              id: l.id,
              productId: l.productId,
              variantId: l.variantId,
              code: i?.code ?? '?',
              label: i?.label ?? 'Unknown product',
              unit: i?.unit ?? null,
              expected: l.expected,
              received: l.received,
              orderedTotal: (po?.lines ?? []).filter((x) => x.variantId === l.variantId).reduce((n, x) => n + x.quantity, 0),
              receivedSoFar: (po?.lines ?? []).filter((x) => x.variantId === l.variantId).reduce((n, x) => n + x.receivedQuantity, 0),
            };
          }),
          location: r.locationId ? await this.locationLabel(r.locationId) : null,
          doneAt: r.doneAt?.toISOString() ?? null,
          doneBy: r.doneById ? { id: r.doneById, name: names.get(r.doneById) ?? 'Staff' } : null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  }

  /* ── checks ──────────────────────────────────────────────────────────── */

  private async requireVendor(id: string): Promise<void> {
    const v = await this.d.masters.find(id);
    if (!v || v.kind !== 'vendor' || v.archived) throw AppError.badRequest('Pick an active vendor.');
  }

  private async lines(input: CreatePoBodyDto['lines'], before: { variantId: string; quantity: number; per?: number | undefined; perName?: string | null | undefined; entry?: UnitChoice | null | undefined }[] = []): Promise<NewPoLine[]> {
    const info = await this.d.products.variantInfo(input.map((l) => l.variantId));
    return input.map((l) => {
      const i = info.get(l.variantId);
      if (!i || i.archived) throw AppError.badRequest('A product on this order is missing or archived.');
      return {
        productId: i.productId,
        variantId: l.variantId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        gstPercent: l.gstPercent ?? i.gstPercent ?? 0,
        ...kept(before.find((x) => x.variantId === l.variantId), i, l),
      };
    });
  }

  private async require(id: string): Promise<PurchaseOrder> {
    const po = await this.d.repo.findPo(id);
    if (!po) throw AppError.notFound('Purchase order not found.');
    return po;
  }

  private async one(po: PurchaseOrder): Promise<PurchaseOrderDto> {
    return (await this.poDtos([po]))[0] as PurchaseOrderDto;
  }

  /** READY receipts keep it open; none left means it is received (closed) or, if nothing came, cancelled. */
  private async recompute(poId: string): Promise<void> {
    const rs = await this.d.repo.receiptsOfPo(poId);
    const ready = rs.some((r) => r.status === 'READY');
    const done = rs.some((r) => r.status === 'DONE');
    // Nothing left waiting: everything came (received), or the rest was cancelled (closed short).
    let closed: PoStatus = 'RECEIVED';
    if (!ready && done) {
      const po = await this.d.repo.findPo(poId);
      if (po?.lines.some((l) => l.receivedQuantity < l.quantity)) closed = 'CLOSED_SHORT';
    }
    const status: PoStatus = ready ? (done ? 'PARTLY_RECEIVED' : 'CONFIRMED') : done ? closed : 'CANCELLED';
    await this.d.repo.setPoStatus(poId, status);
  }

  /* ── replacements for returned goods ─────────────────────────────────── */

  /** A new waiting receipt on the order for goods sent back that the vendor owes again. */
  async openReplacement(poId: string, lines: { productId: string; variantId: string; quantity: number }[]): Promise<{ id: string; number: string }> {
    const receipt = await this.d.repo.createReceipt({
      number: await this.d.repo.nextNumber('RCPT', this.d.now().getFullYear()),
      poId,
      lines: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, expected: l.quantity })),
    });
    for (const l of lines) await this.d.repo.takeBackReceived(poId, l.variantId, l.quantity);
    await this.recompute(poId);
    return { id: receipt.id, number: receipt.number };
  }

  /** Undoes `openReplacement`, only while nothing of it has arrived. */
  async dropReplacement(actor: Actor, receiptId: string, lines: { variantId: string; quantity: number }[]): Promise<void> {
    const receipt = await this.d.repo.findReceipt(receiptId);
    if (!receipt || receipt.status !== 'READY') throw AppError.conflict('The replacement already arrived or was cancelled, so this return cannot be cancelled.');
    for (const l of lines) await this.d.repo.addReceived(receipt.poId, l.variantId, l.quantity);
    await this.cancelReceipt(actor, receiptId);
  }

  /* ── commands ────────────────────────────────────────────────────────── */

  async create(actor: Actor, body: CreatePoBodyDto, opts: { fromBoq?: boolean } = {}): Promise<PurchaseOrderDto> {
    if (!opts.fromBoq && this.d.allowStandalone && !(await this.d.allowStandalone()))
      throw AppError.forbidden('Purchase quotations are made from a project BOQ. An Admin can allow them to be made by hand in Settings.');
    await this.requireVendor(body.vendorId);
    const lines = await this.lines(body.lines);
    // A BOQ already knows its own customer and project.
    if (!opts.fromBoq) await this.requireProjectOfCustomer(body.projectId ?? null, body.customer?.id);
    const now = this.d.now();
    const po = await this.d.repo.createPo({
      number: await this.d.repo.nextNumber('PO', now.getFullYear()),
      vendorId: body.vendorId,
      expectedDate: body.expectedDate,
      note: body.note,
      // Only a project BOQ may link the goods to a customer order.
      salesOrderId: opts.fromBoq ? (body.salesOrderId ?? null) : null,
      source: opts.fromBoq ? 'BOQ' : 'MANUAL',
      customer: body.customer ?? null,
      projectId: body.projectId ?? null,
      lines,
      charges: body.charges ?? [],
      createdById: actor.id,
    });
    const dto = await this.one(po);
    await this.d.audit.record({ actor, action: 'purchase_order.create', entity: 'purchase_order', entityId: po.id, entityLabel: po.number, after: dto });
    return dto;
  }

  private async requireProjectOfCustomer(projectId: string | null, customerId: string | undefined) {
    if (!projectId || !this.d.projects) return;
    const project = await this.d.projects.find(projectId);
    if (!project || project.customerId !== customerId)
      throw AppError.badRequest('Choose a project of the chosen customer.', [{ path: ['projectId'], message: 'Not this customer’s project' }]);
  }

  async update(actor: Actor, id: string, body: UpdatePoBodyDto): Promise<PurchaseOrderDto> {
    const before = await this.require(id);
    if (body.vendorId) await this.requireVendor(body.vendorId);
    // What a BOQ filled in stays as the BOQ set it.
    const link = before.source !== 'BOQ';
    if (link && (body.customer !== undefined || body.projectId !== undefined))
      await this.requireProjectOfCustomer(
        body.projectId !== undefined ? body.projectId : before.projectId,
        body.customer !== undefined ? body.customer?.id : before.customer?.id,
      );
    const patch = {
      ...(link && body.customer !== undefined ? { customer: body.customer } : {}),
      ...(link && body.projectId !== undefined ? { projectId: body.projectId } : {}),
      ...(body.vendorId ? { vendorId: body.vendorId } : {}),
      ...(body.expectedDate !== undefined ? { expectedDate: body.expectedDate } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
      ...(body.lines ? { lines: await this.lines(body.lines, before.lines) } : {}),
      ...(body.charges ? { charges: body.charges } : {}),
    };
    const po = await this.d.repo.updateQuotation(id, patch);
    if (!po) throw AppError.conflict('Only a quotation can be edited. This order is already confirmed.');
    const dto = await this.one(po);
    await this.d.audit.record({ actor, action: 'purchase_order.update', entity: 'purchase_order', entityId: id, entityLabel: po.number, before: await this.one(before), after: dto });
    return dto;
  }

  async confirm(actor: Actor, id: string): Promise<PurchaseOrderDto> {
    // A quotation may be saved half-filled; it cannot be confirmed that way.
    const draft = await this.d.repo.findPo(id);
    if (draft && draft.status === 'QUOTATION') {
      const names = await this.d.products.variantInfo(draft.lines.map((l) => l.variantId));
      const open = draft.lines.filter((l) => !(l.quantity > 0) || !(l.unitPrice > 0));
      if (open.length > 0)
        throw AppError.conflict(
          `Fill in the quantity and price before confirming: ${open.map((l) => names.get(l.variantId)?.productName ?? 'a product').join(', ')}.`,
        );
    }
    const po = await this.d.repo.confirmQuotation(id, this.d.now());
    if (!po) {
      await this.require(id);
      throw AppError.conflict('This order is already confirmed or cancelled.');
    }
    await this.d.repo.createReceipt({
      number: await this.d.repo.nextNumber('RCPT', this.d.now().getFullYear()),
      poId: po.id,
      lines: po.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, expected: l.quantity })),
    });
    const dto = await this.one(po);
    await this.d.audit.record({ actor, action: 'purchase_order.confirm', entity: 'purchase_order', entityId: id, entityLabel: po.number, after: { status: 'CONFIRMED', total: dto.total } });
    return dto;
  }

  async cancel(actor: Actor, id: string): Promise<PurchaseOrderDto> {
    const po = await this.require(id);
    if (po.status === 'RECEIVED' || po.status === 'CLOSED_SHORT' || po.status === 'CANCELLED') {
      throw AppError.conflict(`This order is already ${po.status === 'CANCELLED' ? 'cancelled' : po.status === 'CLOSED_SHORT' ? 'closed' : 'received'}.`);
    }
    if (po.status === 'QUOTATION') await this.d.repo.setPoStatus(id, 'CANCELLED');
    else {
      for (const r of await this.d.repo.receiptsOfPo(id)) {
        if (r.status === 'READY') await this.d.repo.cancelReceipt(r.id);
      }
      await this.recompute(id);
    }
    const after = await this.require(id);
    await this.d.audit.record({ actor, action: 'purchase_order.cancel', entity: 'purchase_order', entityId: id, entityLabel: po.number, before: { status: po.status }, after: { status: after.status } });
    return this.one(after);
  }

  async validateReceipt(actor: Actor, receiptId: string, body: ValidateReceiptBodyDto): Promise<ReceiptDto> {
    const receipt = await this.d.repo.findReceipt(receiptId);
    if (!receipt) throw AppError.notFound('Receipt not found.');
    if (receipt.status !== 'READY') throw AppError.conflict('This receipt was already done or cancelled.');
    const po = await this.d.repo.findPo(receipt.poId);
    let locationId = body.locationId ?? '';
    const direct = body.direct === true;
    if (direct) {
      if (!po?.salesOrderId || !this.d.direct) throw AppError.badRequest('These goods were not bought for a customer order. Put them away in a location.');
    } else {
      const loc = await this.d.masters.find(locationId);
      if (!loc || loc.kind !== 'location' || loc.archived) throw AppError.badRequest('Pick an active location.');
    }
    const byLine = new Map(body.lines.map((l) => [l.lineId, l.quantity]));
    for (const l of receipt.lines) {
      const q = byLine.get(l.id) ?? 0;
      if (q > l.expected) throw AppError.badRequest('You cannot receive more than was ordered.');
    }
    const received = receipt.lines.map((l) => ({ lineId: l.id, quantity: byLine.get(l.id) ?? 0 }));
    if (received.every((r) => r.quantity === 0)) throw AppError.badRequest('Enter what arrived.');
    if (direct) {
      // Check the customer order can take it before anything is written.
      await this.d.direct!.check(
        po!.salesOrderId!,
        receipt.lines.map((l) => ({ variantId: l.variantId, quantity: byLine.get(l.id) ?? 0 })).filter((l) => l.quantity > 0),
        body.earlyReason,
      );
      locationId = await this.d.direct!.locationId();
    }

    const done = await this.d.repo.claimReceipt(receiptId, {
      locationId,
      doneById: actor.id,
      at: this.d.now(),
      received,
    });
    if (!done) throw AppError.conflict('This receipt was just validated by someone else.');

    for (const l of done.lines) {
      if (l.received <= 0) continue;
      await this.d.engine.applyMove({
        productId: l.productId,
        variantId: l.variantId,
        type: 'RECEIPT',
        qty: l.received,
        fromLocationId: null,
        toLocationId: locationId,
        note: `${receipt.number}`,
        byId: actor.id,
        at: done.doneAt ?? this.d.now(),
        requestId: body.requestId ? `${body.requestId}:${l.id}` : undefined,
      });
      await this.d.repo.addReceived(done.poId, l.variantId, l.received);
    }
    const short = done.lines.filter((l) => l.expected - l.received > 0);
    if (short.length > 0) {
      await this.d.repo.createReceipt({
        number: await this.d.repo.nextNumber('RCPT', this.d.now().getFullYear()),
        poId: done.poId,
        lines: short.map((l) => ({ productId: l.productId, variantId: l.variantId, expected: l.expected - l.received })),
      });
    }
    await this.recompute(done.poId);
    if (direct) {
      // It came in and goes straight out: the customer order is delivered by that much, the shelf never holds it.
      await this.d.direct!.deliver(
        actor,
        po!.salesOrderId!,
        done.lines.filter((l) => l.received > 0).map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.received })),
        done.number,
        locationId,
        body.earlyReason,
      );
    } else {
      await this.d.onStockArrived?.(done.lines.filter((l) => l.received > 0).map((l) => l.variantId));
    }
    const [dto] = await this.receiptDtos([done]);
    await this.d.audit.record({
      actor,
      action: 'receipt.validate',
      entity: 'receipt',
      entityId: done.id,
      entityLabel: done.number,
      after: { location: dto?.location, lines: dto?.lines.map((l) => ({ code: l.code, expected: l.expected, received: l.received })), backorder: short.length > 0 },
    });
    return dto as ReceiptDto;
  }

  async cancelReceipt(actor: Actor, receiptId: string): Promise<ReceiptDto> {
    const r = await this.d.repo.cancelReceipt(receiptId);
    if (!r) throw AppError.conflict('Only a receipt that is still waiting can be cancelled.');
    await this.recompute(r.poId);
    await this.d.audit.record({ actor, action: 'receipt.cancel', entity: 'receipt', entityId: r.id, entityLabel: r.number });
    return (await this.receiptDtos([r]))[0] as ReceiptDto;
  }

  /* ── queries ─────────────────────────────────────────────────────────── */

  async get(id: string): Promise<PurchaseOrderDto> {
    return this.one(await this.require(id));
  }

  async list(q: ListPoQueryDto) {
    let vendorIds: string[] | undefined;
    if (q.search) {
      const hit = await this.d.masters.list({ kind: 'vendor', includeArchived: true, search: q.search }, { page: 1, pageSize: 50 });
      vendorIds = hit.items.map((v) => v.id);
    }
    const { items, total } = await this.d.repo.listPo(
      { status: q.status, source: q.source, vendorId: q.vendorId, vendorIds, search: q.search },
      q,
    );
    return { items: await this.poDtos(items), total };
  }

  async vendorOverview(vendorId: string): Promise<VendorOverviewDto> {
    const vendor = await this.d.masters.find(vendorId);
    if (!vendor || vendor.kind !== 'vendor') throw AppError.notFound('Vendor not found.');
    const { items } = await this.d.repo.listPo({ vendorId }, { page: 1, pageSize: 5000 });
    const counted = (await this.poDtos(items)).filter((o) => o.status !== 'QUOTATION' && o.status !== 'CANCELLED');
    const byVariant = new Map<string, VendorPriceDto>();
    // Oldest first, so each product's history reads forward and the last entry is the latest price.
    for (const o of [...counted].sort((a, b) => (a.confirmedAt ?? a.createdAt).localeCompare(b.confirmedAt ?? b.createdAt))) {
      for (const l of o.lines) {
        const at = o.confirmedAt ?? o.createdAt;
        const row = byVariant.get(l.variantId);
        const entry = { at, poId: o.id, poNumber: o.number, quantity: l.quantity, unitPrice: l.unitPrice };
        if (!row) {
          byVariant.set(l.variantId, {
            variantId: l.variantId,
            code: l.code,
            label: l.label,
            unit: l.unit,
            lastPrice: l.unitPrice,
            minPrice: l.unitPrice,
            maxPrice: l.unitPrice,
            totalQuantity: l.quantity,
            lastAt: at,
            history: [entry],
          });
        } else {
          row.lastPrice = l.unitPrice;
          row.minPrice = Math.min(row.minPrice, l.unitPrice);
          row.maxPrice = Math.max(row.maxPrice, l.unitPrice);
          row.totalQuantity += l.quantity;
          row.lastAt = at;
          row.history.push(entry);
        }
      }
    }
    return {
      orders: counted.length,
      openOrders: counted.filter((o) => o.status === 'CONFIRMED' || o.status === 'PARTLY_RECEIVED').length,
      // An order closed short is only what came; an open one counts what was ordered.
      valueBought: counted.reduce((n, o) => n + (o.status === 'CLOSED_SHORT' ? o.receivedTotal : o.total), 0),
      toReceive: counted.reduce((n, o) => n + o.lines.reduce((m, l) => m + Math.max(0, l.quantity - l.receivedQuantity), 0), 0),
      prices: [...byVariant.values()].sort((a, b) => a.label.localeCompare(b.label)).map((p) => ({ ...p, history: [...p.history].reverse() })),
    };
  }

  /** Orders with their vendor's name filled in, for searching and filtering. */
  private async refs() {
    const refs = await this.d.repo.orderRefs();
    const ids = [...new Set(refs.map((r) => r.partyId).filter((x): x is string => !!x))];
    const names = new Map(await Promise.all(ids.map(async (id) => [id, (await this.d.masters.find(id))?.name ?? 'Vendor'] as const)));
    return refs.map((r) => ({ ...r, partyName: r.partyId ? (names.get(r.partyId) ?? null) : null }));
  }

  async receiptFilters() {
    const orders = new Map((await this.refs()).map((r) => [r.id, r]));
    return filterOptions(this.d, (await this.d.repo.receiptIndex()).map((r) => {
      const o = orders.get(r.orderId);
      return { partyId: o?.partyId ?? null, partyName: o?.partyName ?? 'Vendor', projectId: o?.projectId ?? null, variantIds: r.variantIds };
    }));
  }

  async getReceipt(id: string): Promise<ReceiptDto> {
    const r = await this.d.repo.findReceipt(id);
    if (!r) throw AppError.notFound('Receipt not found.');
    return (await this.receiptDtos([r]))[0] as ReceiptDto;
  }

  async listReceipts(q: ListReceiptsQueryDto) {
    const scope = await movementScope(this.d, q, () => this.refs());
    const { items, total } = await this.d.repo.listReceipts({ status: q.status, ...scope }, q);
    return { items: await this.receiptDtos(items), total };
  }
}
