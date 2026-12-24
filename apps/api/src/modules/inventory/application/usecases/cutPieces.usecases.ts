import { randomUUID } from 'node:crypto';
import type {
  CorrectCutPieceBodyDto,
  CreateCutPiecesBodyDto,
  CutPlanDto,
  CutPlanQueryDto,
  RecutPieceBodyDto,
  CutPieceDto,
  ListCutPiecesQueryDto,
  MoveCutPieceBodyDto,
  RemoveCutPieceBodyDto,
} from '@vastu/contracts';
import { DAMAGE_REASON_LABELS } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { CutPiece, CutPieceRepositoryPort, NewCutPiece } from '../../domain/cutPiece.entity.js';
import { planCuts } from '../../domain/cutPlan.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import type { ReturnRepositoryPort } from '../../domain/return.entity.js';
import type { SalesRepositoryPort } from '../../domain/sales.entity.js';
import type { Actor } from './masters.usecases.js';
import type { ProductService, UserNames, VariantInfo } from './products.usecases.js';
import { namesOf, type ProjectLookup } from './projectLookup.js';

export interface CutPieceDeps {
  repo: CutPieceRepositoryPort;
  salesRepo: SalesRepositoryPort;
  returnRepo: ReturnRepositoryPort;
  masters: MasterRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  projects?: ProjectLookup | undefined;
  /** A full bar left the shelf or came back. */
  onStockMoved?: ((variantIds: string[]) => Promise<void>) | undefined;
}

const round = (n: number) => Math.round(n * 100) / 100;
type Origin = Pick<NewCutPiece, 'deliveryId' | 'deliveryNumber' | 'orderId' | 'orderNumber' | 'customerName' | 'projectId'>;
const NO_ORIGIN: Origin = { deliveryId: null, deliveryNumber: null, orderId: null, orderNumber: null, customerName: null, projectId: null };

/** Leftover lengths: saving them, using them up and removing them. */
export class CutPieceService {
  constructor(private readonly d: CutPieceDeps) {}

  private async dtos(items: CutPiece[]): Promise<CutPieceDto[]> {
    const info = await this.d.products.variantInfo(items.map((p) => p.variantId));
    const projects = await namesOf(this.d.projects, items.map((p) => p.projectId));
    const users = new Map((await this.d.users.find([...new Set(items.flatMap((p) => [p.byId, ...(p.history ?? []).map((h) => h.byId)]))])).map((u) => [u.id, u.name]));
    const places = new Map(
      await Promise.all([...new Set(items.map((p) => p.locationId))].map(async (id) => [id, await this.d.products.locationName(id)] as const)),
    );
    return items.map((p) => ({
      id: p.id,
      code: p.code,
      productId: p.productId,
      variantId: p.variantId,
      variantCode: info.get(p.variantId)?.code ?? '?',
      label: info.get(p.variantId)?.label ?? 'Unknown product',
      length: p.length,
      originalLength: p.originalLength,
      status: p.status,
      source: p.source,
      locationId: p.locationId,
      location: places.get(p.locationId) ?? '?',
      deliveryNumber: p.deliveryNumber,
      orderNumber: p.orderNumber,
      customerName: p.customerName,
      projectName: p.projectId ? (projects.get(p.projectId) ?? null) : null,
      note: p.note,
      history: (p.history ?? []).map((h) => ({ at: h.at.toISOString(), by: users.get(h.byId) ?? 'Staff', text: h.text })),
      by: { id: p.byId, name: users.get(p.byId) ?? 'Staff' },
      at: p.at.toISOString(),
    }));
  }

  private async one(p: CutPiece) {
    return (await this.dtos([p]))[0] as CutPieceDto;
  }

  private async requireLocation(id: string) {
    const loc = await this.d.masters.find(id);
    if (!loc || loc.kind !== 'location' || loc.archived) throw AppError.badRequest('Pick an active location.');
  }

  private async requireAvailable(id: string) {
    const p = await this.d.repo.find(id);
    if (!p) throw AppError.notFound('Cut piece not found.');
    if (p.status !== 'AVAILABLE') throw AppError.conflict(`${p.code} is not available any more.`);
    return p;
  }

  private async locked<T>(key: string, run: () => Promise<T>): Promise<T> {
    if (!(await this.d.repo.lock(key))) throw AppError.conflict('Someone else is saving this right now. Try again.');
    try {
      return await run();
    } finally {
      await this.d.repo.unlock(key);
    }
  }

  private async log(actor: Actor, action: string, piece: CutPiece, after: unknown) {
    await this.d.audit.record({ actor, action, entity: 'cut_piece', entityId: piece.id, entityLabel: piece.code, after });
  }

  private async stockMoved(variantId: string) {
    try {
      await this.d.onStockMoved?.([variantId]);
    } catch {
      /* the next stock change looks again */
    }
  }

  /**
   * Where a delivery leftover comes from, after checking there is that much to be left over: all the
   * bars of this size delivered on the order, less those returned whole and leftovers already saved.
   */
  private async fromDelivery(deliveryId: string, variantId: string, info: VariantInfo, lengths: number[]): Promise<Origin> {
    const delivery = await this.d.salesRepo.findDelivery(deliveryId);
    if (!delivery || delivery.status !== 'DONE') throw AppError.badRequest('Only a finished delivery has leftovers.');
    if (!delivery.lines.some((l) => l.variantId === variantId && !l.cutLength && l.delivered > 0))
      throw AppError.badRequest('That product did not go out on this delivery.');
    const so = await this.d.salesRepo.findSo(delivery.soId);
    if (!so) throw AppError.notFound('Sales order not found.');
    const bars = (await this.d.salesRepo.deliveriesOfSo(so.id))
      .filter((x) => x.status === 'DONE')
      .flatMap((x) => x.lines)
      .filter((l) => l.variantId === variantId && !l.cutLength)
      .reduce((n, l) => n + l.delivered, 0);
    const returned = (await this.d.returnRepo.ofOrder('CUSTOMER', so.id))
      .flatMap((r) => r.lines)
      .filter((l) => l.variantId === variantId)
      .reduce((n, l) => n + l.quantity, 0);
    const saved = (await this.d.repo.ofOrder(so.id))
      .filter((p) => p.variantId === variantId && p.source !== 'ORDER')
      .reduce((n, p) => n + p.originalLength, 0);
    const left = round(Math.max(0, bars - returned) * (info.cutLength as number) - saved);
    const asked = round(lengths.reduce((n, l) => n + l, 0));
    if (asked > left)
      throw AppError.badRequest(`Only ${Math.max(0, left)} ft of ${info.code} can still be left over from ${so.number}.`);
    return {
      deliveryId: delivery.id,
      deliveryNumber: delivery.number,
      orderId: so.id,
      orderNumber: so.number,
      customerName: so.customer.name,
      projectId: so.projectId,
    };
  }

  async create(actor: Actor, body: CreateCutPiecesBodyDto): Promise<CutPieceDto[]> {
    const info = (await this.d.products.variantInfo([body.variantId])).get(body.variantId);
    if (!info || !info.cutLength) throw AppError.badRequest('Pick a product that can be cut, with its length set.');
    const bar = info.cutLength;
    if (body.lengths.some((l) => l > bar)) throw AppError.badRequest(`A piece cannot be longer than the ${bar} ft bar.`);
    if (body.source === 'CUT' && round(body.lengths.reduce((n, l) => n + l, 0)) > bar)
      throw AppError.badRequest(`The pieces add up to more than the ${bar} ft bar.`);
    await this.requireLocation(body.locationId);
    const at = this.d.now();
    const save = async (origin: Origin) => {
      const batchId = randomUUID();
      return this.d.repo.createMany(
        body.lengths.map((length) => ({
          ...origin,
          batchId,
          productId: info.productId,
          variantId: body.variantId,
          originalLength: length,
          source: body.source,
          locationId: body.locationId,
          barLocationId: body.source === 'CUT' ? body.barLocationId : null,
          note: body.note,
          byId: actor.id,
          at,
        })),
      );
    };

    let made: CutPiece[];
    if (body.source === 'DELIVERY') {
      made = await this.locked(`cut:${body.deliveryId}`, async () =>
        save(await this.fromDelivery(body.deliveryId as string, body.variantId, info, body.lengths)),
      );
    } else if (body.source === 'CUT') {
      const barMove = {
        productId: info.productId,
        variantId: body.variantId,
        type: 'CUT' as const,
        qty: 1,
        byId: actor.id,
      };
      const out = await this.d.engine.applyMove({ ...barMove, fromLocationId: body.barLocationId, toLocationId: null, note: 'Cut into pieces', at });
      if (!out.ok) throw AppError.conflict(`There is no free bar of ${info.code} in that location.`);
      try {
        made = await save(NO_ORIGIN);
      } catch (err) {
        await this.d.engine.applyMove({ ...barMove, fromLocationId: null, toLocationId: body.barLocationId, note: 'Undone: the cut could not be saved', at });
        throw err;
      }
    } else {
      made = await save(NO_ORIGIN);
    }
    // A delivery waiting for this size may be able to use the new pieces.
    await this.stockMoved(body.variantId);
    const dtos = await this.dtos(made);
    for (const p of made) await this.log(actor, 'cut_piece.create', p, { source: p.source, length: p.originalLength, product: info.code });
    return dtos;
  }

  private entry(actor: Actor, p: CutPiece, kind: NonNullable<CutPiece['history']>[number]['kind'], text: string) {
    return [...(p.history ?? []), { kind, text, byId: actor.id, at: this.d.now() }];
  }

  /** Cut from a piece: some is used up, some becomes new pieces, the rest keeps this code. */
  async recut(actor: Actor, id: string, body: RecutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const used = body.used ?? 0;
    const taken = round(used + body.split.reduce((n, l) => n + l, 0));
    if (taken > p.length) throw AppError.badRequest(`${p.code} is only ${p.length} ft long.`);
    const left = round(p.length - taken);
    const done = [used ? `used ${used} ft` : '', body.split.length ? `cut off ${body.split.join(' + ')} ft` : ''].filter(Boolean).join(', ');
    const text = `${done}; ${left} ft left${body.note ? ` (${body.note})` : ''}`;
    const next = await this.d.repo.change(id, p.length, {
      ...(left > 0 ? { length: left } : { length: 0, status: 'USED' as const }),
      history: this.entry(actor, p, 'CUT', text),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    if (body.split.length > 0) {
      const batchId = randomUUID();
      await this.d.repo.createMany(
        body.split.map((length) => ({
          ...NO_ORIGIN,
          batchId,
          productId: p.productId,
          variantId: p.variantId,
          originalLength: length,
          source: 'SPLIT' as const,
          locationId: p.locationId,
          barLocationId: null,
          note: `From ${p.code}`,
          byId: actor.id,
          at: this.d.now(),
        })),
      );
      await this.stockMoved(p.variantId);
    }
    await this.log(actor, 'cut_piece.use', p, { used, split: body.split, left, note: body.note });
    return this.one(next);
  }

  async correct(actor: Actor, id: string, body: CorrectCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const bar = (await this.d.products.variantInfo([p.variantId])).get(p.variantId)?.cutLength;
    if (bar && body.length > bar) throw AppError.badRequest(`A piece cannot be longer than the ${bar} ft bar.`);
    const next = await this.d.repo.change(id, p.length, {
      length: body.length,
      history: this.entry(actor, p, 'CORRECT', `length corrected from ${p.length} to ${body.length} ft: ${body.reason}`),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, 'cut_piece.correct', p, { from: p.length, to: body.length, reason: body.reason });
    if (body.length > p.length) await this.stockMoved(p.variantId);
    return this.one(next);
  }

  async remove(actor: Actor, id: string, body: RemoveCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const why = body.damaged ? `damaged: ${body.reason}` : `removed: ${body.reason}`;
    const next = await this.d.repo.change(id, p.length, {
      status: 'SCRAPPED',
      history: this.entry(actor, p, 'REMOVE', why),
      ...(body.damaged ? { damaged: { reason: body.damaged, note: body.reason === DAMAGE_REASON_LABELS[body.damaged] ? null : body.reason, byId: actor.id, at: this.d.now() } } : {}),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, body.damaged ? 'cut_piece.damage' : 'cut_piece.remove', p, { length: p.length, reason: body.reason });
    return this.one(next);
  }

  /** A piece marked damaged by mistake goes back on the shelf. */
  async undoDamage(actor: Actor, id: string): Promise<CutPieceDto> {
    const p = await this.d.repo.find(id);
    if (!p) throw AppError.notFound('Cut piece not found.');
    const next = await this.d.repo.restoreDamaged(id, this.entry(actor, p, 'CORRECT', 'damage entry undone'));
    if (!next) throw AppError.conflict(`${p.code} is not marked damaged.`);
    await this.log(actor, 'cut_piece.damage_undo', p, { length: p.length });
    await this.stockMoved(p.variantId);
    return this.one(next);
  }

  async move(actor: Actor, id: string, body: MoveCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    await this.requireLocation(body.locationId);
    const to = await this.d.products.locationName(body.locationId);
    const next = await this.d.repo.change(id, p.length, { locationId: body.locationId, history: this.entry(actor, p, 'MOVE', `moved to ${to}`) });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, 'cut_piece.move', p, { to });
    return this.one(next);
  }

  /** What an order line of cut lengths would take, without holding anything. */
  async plan(q: CutPlanQueryDto): Promise<CutPlanDto> {
    const size = await this.d.products.nearestSize(q.variantId, q.length);
    if (!size) throw AppError.badRequest(`No size of this product can be cut to ${q.length} ft.`);
    const info = (await this.d.products.variantInfo([size.variantId])).get(size.variantId)!;
    const plan = planCuts(await this.d.repo.availableFor(await this.d.products.sameKind(size.variantId), q.length), q.count, q.length, size.barLength);
    const racks = (await this.d.products.cuttableSizes()).find((x) => x.variantId === size.variantId)?.racks ?? [];
    return {
      variantId: size.variantId,
      label: info.label,
      barLength: size.barLength,
      salePrice: info.salePrice ?? null,
      fromPieces: plan.fromPieces,
      bars: plan.bars,
      freeBars: racks.reduce((n, r) => n + r.free, 0),
    };
  }

  async list(q: ListCutPiecesQueryDto) {
    const text = q.search?.trim();
    const match = text
      ? { text, variantIds: (await this.d.products.catalog(text, 50)).map((v) => v.variantId) }
      : undefined;
    const { items, total } = await this.d.repo.list({ status: q.status, variantId: q.variantId, minLength: q.minLength, match }, q);
    return { items: await this.dtos(items), total };
  }
}
