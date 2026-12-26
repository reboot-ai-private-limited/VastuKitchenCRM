import {
  DAMAGE_REASON_LABELS,
  type CreateDamageBodyDto,
  type DamageDto,
  type DamagesPageDto,
  type ListDamagesQueryDto, type BoxSize, toFeet} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { inventoryProductsFolder, isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import { sizeOfPiece, type CutPieceRepositoryPort } from '../../domain/cutPiece.entity.js';
import type { Damage, DamageRepositoryPort } from '../../domain/damage.entity.js';
import type { MasterRepositoryPort } from '../../domain/master.entity.js';
import type { ImageRef, StockEnginePort } from '../../domain/product.entity.js';
import type { ReturnRepositoryPort } from '../../domain/return.entity.js';
import type { Actor } from './masters.usecases.js';
import type { ProductService } from './products.usecases.js';
import { rangeOf } from './report.usecases.js';

export interface DamageDeps {
  repo: DamageRepositoryPort;
  returnRepo: ReturnRepositoryPort;
  cutRepo: CutPieceRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  masters: MasterRepositoryPort;
  storage: StoragePort;
  users: { find(ids: string[]): Promise<{ id: string; name: string }[]> };
  audit: AuditPublicContract;
  now: () => Date;
  /** Stock changed, so waiting deliveries may be filled. */
  onStockMoved?: ((variantIds: string[]) => Promise<void>) | undefined;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
type Row = Omit<DamageDto, 'code' | 'label' | 'unit' | 'by' | 'location' | 'value'> & {
  byId: string;
  locationId: string | null;
  /** undefined: price it at today's cost. */
  unitCost: number | null | undefined;
};

/** How much of a whole unit a piece is, when both sizes have the same sides to compare. */
const shareOf = (piece: BoxSize, whole: BoxSize | null | undefined): number | null => {
  if (!whole || !piece.width !== !whole.width) return null;
  const area = (s: BoxSize) => toFeet(s.length, s.unit) * (s.width ? toFeet(s.width, s.unit) : 1);
  return Math.min(1, area(piece) / area(whole));
};

const pieceCost = (i: { costPrice: number | null; per: number } | undefined) => (i?.costPrice == null ? null : i.costPrice / i.per);

export class DamageService {
  constructor(private readonly d: DamageDeps) {}

  private photoRef(p: { publicId: string; width?: number | undefined; height?: number | undefined; bytes?: number | undefined } | null | undefined): ImageRef | null {
    if (!p) return null;
    if (!isInFolder(p.publicId, inventoryProductsFolder(this.d.storage.rootFolder))) throw AppError.badRequest('That picture was not uploaded here.');
    return { publicId: p.publicId, width: p.width ?? null, height: p.height ?? null, bytes: p.bytes ?? null };
  }

  async create(actor: Actor, body: CreateDamageBodyDto): Promise<{ id: string }> {
    if (body.requestId) {
      const seen = await this.d.repo.findByRequest(body.requestId);
      if (seen) return { id: seen.id };
    }
    const info = (await this.d.products.variantInfo([body.variantId])).get(body.variantId);
    if (!info) throw AppError.notFound('Variant not found.');
    const loc = await this.d.masters.find(body.locationId);
    if (!loc || loc.kind !== 'location' || loc.archived) throw AppError.badRequest('Pick an active location.');
    const photo = this.photoRef(body.photo);
    const at = this.d.now();
    const note = body.note?.trim() || null;
    const move = (from: string | null, to: string | null, text: string, requestId?: string) =>
      this.d.engine.applyMove({
        productId: info.productId,
        variantId: body.variantId,
        type: 'DAMAGE',
        qty: body.quantity,
        fromLocationId: from,
        toLocationId: to,
        note: text,
        byId: actor.id,
        at,
        ...(requestId ? { requestId } : {}),
      });
    const out = await move(body.locationId, null, `Damaged: ${DAMAGE_REASON_LABELS[body.reason]}${note ? ` · ${note}` : ''}`, body.requestId);
    if (!out.ok) {
      if (out.reason === 'DUPLICATE') throw AppError.conflict('That was already recorded.');
      throw AppError.conflict(
        `Only ${out.available ?? 0} of ${info.code} can be marked damaged there. Stock promised to a sales order stays until that delivery is cancelled.`,
      );
    }
    let saved: Damage;
    try {
      saved = await this.d.repo.create({
        productId: info.productId,
        variantId: body.variantId,
        locationId: body.locationId,
        quantity: body.quantity,
        reason: body.reason,
        note,
        photo,
        unitCost: pieceCost(info),
        requestId: body.requestId ?? null,
        byId: actor.id,
        at,
      });
    } catch (err) {
      await move(null, body.locationId, 'Undone: the damage entry could not be saved');
      throw err;
    }
    await this.d.audit.record({
      actor,
      action: 'damage.create',
      entity: 'damage',
      entityId: saved.id,
      entityLabel: await this.label(saved, info),
      after: { quantity: saved.quantity, reason: DAMAGE_REASON_LABELS[saved.reason], note },
    });
    await this.d.onStockMoved?.([saved.variantId]);
    return { id: saved.id };
  }

  /** For a wrong entry: the stock goes back where it was. */
  async undo(actor: Actor, id: string): Promise<{ id: string }> {
    const d = await this.d.repo.claimUndo(id, actor.id, this.d.now());
    if (!d) {
      if (await this.d.repo.find(id)) throw AppError.conflict('This entry was already undone.');
      throw AppError.notFound('Damage entry not found.');
    }
    const out = await this.d.engine.applyMove({
      productId: d.productId,
      variantId: d.variantId,
      type: 'DAMAGE',
      qty: d.quantity,
      fromLocationId: null,
      toLocationId: d.locationId,
      note: 'Damage entry undone',
      byId: actor.id,
      at: this.d.now(),
    });
    if (!out.ok) {
      await this.d.repo.releaseUndo(id);
      throw AppError.conflict('The stock could not be put back. Please try again.');
    }
    const info = (await this.d.products.variantInfo([d.variantId])).get(d.variantId);
    await this.d.audit.record({
      actor,
      action: 'damage.undo',
      entity: 'damage',
      entityId: d.id,
      entityLabel: await this.label(d, info),
      before: { quantity: d.quantity, reason: DAMAGE_REASON_LABELS[d.reason], note: d.note },
    });
    await this.d.onStockMoved?.([d.variantId]);
    return { id: d.id };
  }

  private async label(d: Damage, info?: { productName: string; code: string }): Promise<string> {
    return `${info ? `${info.productName} (${info.code})` : 'Product'} × ${d.quantity} at ${await this.d.products.locationName(d.locationId)}`;
  }

  /** Both sources in [from, to), newest first. */
  private async rows(from?: Date, to?: Date, productId?: string): Promise<Row[]> {
    const [own, returns, pieces] = await Promise.all([
      this.d.repo.standing({ from, to, productId }),
      this.d.returnRepo.withDamage(from, to),
      this.d.cutRepo.damagedBetween(from, to),
    ]);
    const rows: Row[] = own.map((d) => {
      const urls = d.photo ? this.d.storage.imageUrls(d.photo.publicId) : null;
      return {
        id: d.id,
        source: 'WAREHOUSE',
        piece: null,
        at: d.at.toISOString(),
        productId: d.productId,
        variantId: d.variantId,
        quantity: d.quantity,
        reason: DAMAGE_REASON_LABELS[d.reason],
        note: d.note,
        returnNumber: null,
        photo: urls ? { url: urls.url, thumbUrl: urls.thumbUrl } : null,
        byId: d.byId,
        locationId: d.locationId,
        unitCost: d.unitCost,
      };
    });
    for (const r of returns) {
      r.lines.forEach((l, i) => {
        if (l.damaged <= 0 || (productId && l.productId !== productId)) return;
        rows.push({
          id: `${r.id}:${i}`,
          source: 'CUSTOMER_RETURN',
          piece: null,
          at: r.at.toISOString(),
          productId: l.productId,
          variantId: l.variantId,
          quantity: l.damaged,
          reason: r.reason,
          note: null,
          returnNumber: r.number,
          photo: null,
          byId: r.byId,
          locationId: null,
          unitCost: undefined,
        });
      });
    }
    for (const c of pieces) {
      if (!c.damaged || (productId && c.productId !== productId)) continue;
      rows.push({
        id: c.id,
        source: 'CUT_PIECE',
        piece: { code: c.code, size: sizeOfPiece(c) },
        at: c.damaged.at.toISOString(),
        productId: c.productId,
        variantId: c.variantId,
        quantity: 1,
        reason: DAMAGE_REASON_LABELS[c.damaged.reason],
        note: c.damaged.note,
        returnNumber: null,
        photo: null,
        byId: c.damaged.byId,
        locationId: c.locationId,
        unitCost: undefined,
      });
    }
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  }

  /** How much of each variant was damaged in [from, to): full units, and cut pieces apart. */
  async byVariant(from: Date, to: Date): Promise<Map<string, { units: number; pieces: number }>> {
    const out = new Map<string, { units: number; pieces: number }>();
    for (const r of await this.rows(from, to)) {
      const t = out.get(r.variantId) ?? { units: 0, pieces: 0 };
      if (r.piece) t.pieces += 1;
      else t.units = round(t.units + r.quantity);
      out.set(r.variantId, t);
    }
    return out;
  }

  async list(q: ListDamagesQueryDto & { page: number; pageSize: number; search?: string | undefined }, money: boolean): Promise<DamagesPageDto> {
    const range = q.from || q.to ? rangeOf({ from: q.from ?? q.to, to: q.to ?? q.from }, this.d.now()) : null;
    const all = await this.rows(range?.from, range?.to, q.productId);
    const info = await this.d.products.variantInfo([...new Set(all.map((r) => r.variantId))]);
    const needle = q.search?.trim().toLowerCase();
    const found = needle
      ? all.filter((r) => [info.get(r.variantId)?.code, info.get(r.variantId)?.label, r.returnNumber, r.piece?.code].some((t) => t?.toLowerCase().includes(needle)))
      : all;
    const valueOf = (r: Row): number | null => {
      const cost = r.unitCost === undefined ? (pieceCost(info.get(r.variantId))) : r.unitCost;
      // A piece is worth its share of a whole one.
      const bar = info.get(r.variantId);
      const share = r.piece ? shareOf(r.piece.size, bar?.size) : r.quantity;
      return money && cost !== null && share !== null ? Math.round(cost * share * 100) / 100 : null;
    };
    const shown = found.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const names = new Map((await this.d.users.find([...new Set(shown.map((r) => r.byId))])).map((u) => [u.id, u.name]));
    const items = await Promise.all(
      shown.map(async (r): Promise<DamageDto> => {
        const { byId, locationId, unitCost, ...rest } = r;
        const v = info.get(r.variantId);
        return {
          ...rest,
          code: v?.code ?? '',
          label: v?.label ?? 'Removed product',
          unit: v?.unit ?? null,
          location: locationId ? await this.d.products.locationName(locationId) : null,
          by: { id: byId, name: names.get(byId) ?? 'Staff' },
          value: valueOf({ ...r, unitCost }),
        };
      }),
    );
    return {
      items,
      page: q.page,
      pageSize: q.pageSize,
      total: found.length,
      totalPages: Math.max(1, Math.ceil(found.length / q.pageSize)),
      totalQuantity: round(found.reduce((n, r) => n + (r.piece ? 0 : r.quantity), 0)),
      totalPieces: found.filter((r) => r.piece).length,
      totalValue: money ? Math.round(found.reduce((n, r) => n + (valueOf(r) ?? 0), 0) * 100) / 100 : null,
    };
  }
}
