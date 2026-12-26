import { randomUUID } from 'node:crypto';
import { boxText, DAMAGE_REASON_LABELS, type BoxSize, type CorrectCutPieceBodyDto, type CreateCutPiecesBodyDto, type CutPieceDto, type CutRackDto, type ListCutPiecesQueryDto, type MoveCutPieceBodyDto, type RecutPieceBodyDto, type RemoveCutPieceBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import { sizeOfPiece, type CutPiece, type CutPieceRepositoryPort, type NewCutPiece } from '../../domain/cutPiece.entity.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import type { SalesRepositoryPort } from '../../domain/sales.entity.js';
import type { Actor } from './masters.usecases.js';
import type { ProductService, UserNames } from './products.usecases.js';
import { namesOf, type ProjectLookup } from './projectLookup.js';

export interface CutPieceDeps {
  repo: CutPieceRepositoryPort;
  salesRepo: SalesRepositoryPort;
  masters: MasterRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  projects?: ProjectLookup | undefined;
  /** A full unit left the shelf or came back. */
  onStockMoved?: ((variantIds: string[]) => Promise<void>) | undefined;
}

type Origin = Pick<NewCutPiece, 'deliveryId' | 'deliveryNumber' | 'orderId' | 'orderNumber' | 'customerName' | 'projectId'>;
const NO_ORIGIN: Origin = { deliveryId: null, deliveryNumber: null, orderId: null, orderNumber: null, customerName: null, projectId: null };
/** The size fields of a new piece. */
export const pieceSize = (s: BoxSize) => ({ originalLength: s.length, originalWidth: s.width ?? null, originalHeight: s.height ?? null, unit: s.unit });
const sizeFields = (s: BoxSize) => ({ length: s.length, width: s.width ?? null, height: s.height ?? null, unit: s.unit });

/** Leftover pieces: saving them as staff typed them, using them up and removing them. */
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
      unit: info.get(p.variantId)?.unit ?? null,
      size: sizeOfPiece(p),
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

  /** Where a delivery leftover comes from. The product must have gone out whole on it. */
  private async fromDelivery(deliveryId: string, variantId: string): Promise<Origin> {
    const delivery = await this.d.salesRepo.findDelivery(deliveryId);
    if (!delivery || delivery.status !== 'DONE') throw AppError.badRequest('Only a finished delivery has leftovers.');
    if (!delivery.lines.some((l) => l.variantId === variantId && !l.cuts?.length && l.delivered > 0))
      throw AppError.badRequest('That product did not go out on this delivery.');
    const so = await this.d.salesRepo.findSo(delivery.soId);
    if (!so) throw AppError.notFound('Sales order not found.');
    return {
      deliveryId: delivery.id,
      deliveryNumber: delivery.number,
      orderId: so.id,
      orderNumber: so.number,
      customerName: so.customer.name,
      projectId: so.projectId,
    };
  }

  /** The locations holding at least one whole unit of a product. */
  async racks(variantId: string): Promise<CutRackDto[]> {
    const rows = (await this.d.engine.quants([variantId])).filter((q) => q.qty >= 1);
    return Promise.all(rows.map(async (q) => ({ locationId: q.locationId, location: await this.d.products.locationName(q.locationId), quantity: q.qty })));
  }

  async create(actor: Actor, body: CreateCutPiecesBodyDto): Promise<CutPieceDto[]> {
    const info = (await this.d.products.variantInfo([body.variantId])).get(body.variantId);
    if (!info || info.archived) throw AppError.badRequest('Pick a product.');
    await this.requireLocation(body.locationId);
    const origin = body.source === 'DELIVERY' ? await this.fromDelivery(body.deliveryId as string, body.variantId) : NO_ORIGIN;
    const at = this.d.now();
    const save = () => {
      const batchId = randomUUID();
      return this.d.repo.createMany(
        body.pieces.map((size) => ({
          ...origin,
          ...pieceSize(size),
          batchId,
          productId: info.productId,
          variantId: body.variantId,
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
    if (body.source === 'CUT') {
      const move = { productId: info.productId, variantId: body.variantId, type: 'CUT' as const, qty: 1, byId: actor.id };
      const out = await this.d.engine.applyMove({ ...move, fromLocationId: body.barLocationId, toLocationId: null, note: 'Cut into pieces', at });
      if (!out.ok) throw AppError.conflict(`There is no free ${info.code} in that location.`);
      try {
        made = await save();
      } catch (err) {
        await this.d.engine.applyMove({ ...move, fromLocationId: null, toLocationId: body.barLocationId, note: 'Undone: the cut could not be saved', at });
        throw err;
      }
      await this.stockMoved(body.variantId);
    } else {
      made = await save();
    }
    const dtos = await this.dtos(made);
    for (const p of made) await this.log(actor, 'cut_piece.create', p, { source: p.source, size: boxText(sizeOfPiece(p)), product: info.code });
    return dtos;
  }

  private entry(actor: Actor, p: CutPiece, kind: NonNullable<CutPiece['history']>[number]['kind'], text: string) {
    return [...(p.history ?? []), { kind, text, byId: actor.id, at: this.d.now() }];
  }

  /** Cut from a piece: staff type every piece left. The first keeps this code, the others are new. */
  async recut(actor: Actor, id: string, body: RecutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const [first, ...others] = body.left;
    const done = first ? `cut; left ${body.left.map(boxText).join(' and ')}` : 'cut; nothing left';
    const next = await this.d.repo.change(p.id, sizeOfPiece(p), {
      ...(first ? sizeFields(first) : { status: 'USED' as const }),
      history: this.entry(actor, p, 'CUT', `${done}${body.note ? ` (${body.note})` : ''}`),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    if (others.length > 0) {
      const batchId = randomUUID();
      await this.d.repo.createMany(
        others.map((size) => ({
          ...NO_ORIGIN,
          ...pieceSize(size),
          batchId,
          productId: p.productId,
          variantId: p.variantId,
          source: 'SPLIT' as const,
          locationId: p.locationId,
          barLocationId: null,
          note: `From ${p.code}`,
          byId: actor.id,
          at: this.d.now(),
        })),
      );
    }
    await this.log(actor, 'cut_piece.use', p, { was: boxText(sizeOfPiece(p)), left: body.left.map(boxText), note: body.note });
    return this.one(next);
  }

  async correct(actor: Actor, id: string, body: CorrectCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const from = boxText(sizeOfPiece(p));
    const to = boxText(body.size);
    const next = await this.d.repo.change(id, sizeOfPiece(p), {
      ...sizeFields(body.size),
      history: this.entry(actor, p, 'CORRECT', `size corrected from ${from} to ${to}: ${body.reason}`),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, 'cut_piece.correct', p, { from, to, reason: body.reason });
    return this.one(next);
  }

  async remove(actor: Actor, id: string, body: RemoveCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    const why = body.damaged ? `damaged: ${body.reason}` : `removed: ${body.reason}`;
    const next = await this.d.repo.change(id, sizeOfPiece(p), {
      status: 'SCRAPPED',
      history: this.entry(actor, p, 'REMOVE', why),
      ...(body.damaged ? { damaged: { reason: body.damaged, note: body.reason === DAMAGE_REASON_LABELS[body.damaged] ? null : body.reason, byId: actor.id, at: this.d.now() } } : {}),
    });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, body.damaged ? 'cut_piece.damage' : 'cut_piece.remove', p, { size: boxText(sizeOfPiece(p)), reason: body.reason });
    return this.one(next);
  }

  /** A piece marked damaged by mistake goes back on the shelf. */
  async undoDamage(actor: Actor, id: string): Promise<CutPieceDto> {
    const p = await this.d.repo.find(id);
    if (!p) throw AppError.notFound('Cut piece not found.');
    const next = await this.d.repo.restoreDamaged(id, this.entry(actor, p, 'CORRECT', 'damage entry undone'));
    if (!next) throw AppError.conflict(`${p.code} is not marked damaged.`);
    await this.log(actor, 'cut_piece.damage_undo', p, { size: boxText(sizeOfPiece(p)) });
    return this.one(next);
  }

  async move(actor: Actor, id: string, body: MoveCutPieceBodyDto): Promise<CutPieceDto> {
    const p = await this.requireAvailable(id);
    await this.requireLocation(body.locationId);
    const to = await this.d.products.locationName(body.locationId);
    const next = await this.d.repo.change(id, sizeOfPiece(p), { locationId: body.locationId, history: this.entry(actor, p, 'MOVE', `moved to ${to}`) });
    if (!next) throw AppError.conflict('Someone else just changed this piece.');
    await this.log(actor, 'cut_piece.move', p, { to });
    return this.one(next);
  }

  async list(q: ListCutPiecesQueryDto) {
    const text = q.search?.trim();
    const match = text
      ? { text, variantIds: (await this.d.products.catalog(text, 50)).map((v) => v.variantId) }
      : undefined;
    const { items, total } = await this.d.repo.list({ status: q.status, variantId: q.variantId, match }, q);
    return { items: await this.dtos(items), total };
  }
}
