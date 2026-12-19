import type { CreateTransferBodyDto, TransferDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { StockEnginePort } from '../../domain/product.entity.js';
import type { Transfer, TransferRepositoryPort } from '../../domain/transfer.entity.js';
import type { Actor } from './masters.usecases.js';
import type { ProductService, UserNames } from './products.usecases.js';

export interface TransferDeps {
  repo: TransferRepositoryPort;
  products: ProductService;
  engine: StockEnginePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
}

/** Stock moved from one location to another (Rack 1 → Quality area). It happens at once; reserved stock stays put. */
export class TransferService {
  constructor(private readonly d: TransferDeps) {}

  private async dtos(items: Transfer[]): Promise<TransferDto[]> {
    const info = await this.d.products.variantInfo(items.flatMap((t) => t.lines.map((l) => l.variantId)));
    const names = new Map(
      (await this.d.users.find([...new Set(items.map((t) => t.byId).filter((x): x is string => !!x))])).map((u) => [u.id, u.name]),
    );
    return Promise.all(
      items.map(async (t) => ({
        id: t.id,
        number: t.number,
        from: await this.d.products.locationName(t.fromLocationId),
        to: await this.d.products.locationName(t.toLocationId),
        note: t.note,
        lines: t.lines.map((l) => ({
          variantId: l.variantId,
          code: info.get(l.variantId)?.code ?? '?',
          label: info.get(l.variantId)?.label ?? 'Unknown product',
          unit: info.get(l.variantId)?.unit ?? null,
          quantity: l.quantity,
        })),
        by: t.byId ? { id: t.byId, name: names.get(t.byId) ?? 'Staff' } : null,
        at: t.at.toISOString(),
      })),
    );
  }

  async create(actor: Actor, body: CreateTransferBodyDto): Promise<TransferDto> {
    const at = this.d.now();
    const info = await this.d.products.variantInfo(body.lines.map((l) => l.variantId));
    for (const l of body.lines) {
      const i = info.get(l.variantId);
      if (!i || i.archived) throw AppError.badRequest('A product in this move is missing or archived.');
    }
    const quants = await this.d.engine.quants(body.lines.map((l) => l.variantId));
    for (const l of body.lines) {
      const q = quants.find((x) => x.variantId === l.variantId && x.locationId === body.fromLocationId);
      const free = (q?.qty ?? 0) - (q?.reserved ?? 0);
      if (free < l.quantity) {
        throw AppError.conflict(`Only ${free} of ${info.get(l.variantId)?.code ?? 'this product'} is free to move there.`);
      }
    }
    const done: typeof body.lines = [];
    const undo = async () => {
      for (const l of done) {
        await this.d.engine.applyMove({
          productId: info.get(l.variantId)?.productId ?? '',
          variantId: l.variantId,
          type: 'TRANSFER',
          qty: l.quantity,
          fromLocationId: body.toLocationId,
          toLocationId: body.fromLocationId,
          note: 'Undone: the move could not finish',
          byId: actor.id,
          at: this.d.now(),
        });
      }
    };
    const number = await this.d.repo.nextNumber('INT', at.getFullYear());
    for (const l of body.lines) {
      const out = await this.d.engine.applyMove({
        productId: info.get(l.variantId)?.productId ?? '',
        variantId: l.variantId,
        type: 'TRANSFER',
        qty: l.quantity,
        fromLocationId: body.fromLocationId,
        toLocationId: body.toLocationId,
        note: number,
        byId: actor.id,
        at,
        requestId: body.requestId ? `${body.requestId}:${l.variantId}` : undefined,
      });
      if (!out.ok) {
        await undo();
        throw AppError.conflict('Someone else just used that stock. Check the quantities and try again.');
      }
      done.push(l);
    }
    const t = await this.d.repo.create({
      number,
      fromLocationId: body.fromLocationId,
      toLocationId: body.toLocationId,
      note: body.note,
      lines: body.lines.map((l) => ({ productId: info.get(l.variantId)?.productId ?? '', variantId: l.variantId, quantity: l.quantity })),
      byId: actor.id,
      at,
    });
    const [dto] = await this.dtos([t]);
    await this.d.audit.record({
      actor,
      action: 'transfer.create',
      entity: 'transfer',
      entityId: t.id,
      entityLabel: t.number,
      after: { from: dto?.from, to: dto?.to, lines: dto?.lines.map((l) => ({ code: l.code, quantity: l.quantity })) },
    });
    return dto as TransferDto;
  }

  async list(q: { page: number; pageSize: number }) {
    const { items, total } = await this.d.repo.list(q);
    return { items: await this.dtos(items), total };
  }
}
