import { inventoryLevelOf, type CatalogVariantDto, type CountStockBodyDto, type CreateProductBodyDto, type ImageDto, type ImageInputDto, type ListProductsQueryDto, type MasterKind, type ProductDto, type StockAtLocationDto, type StockMoveDto, type UpdateProductBodyDto, type VariantInputDto, variantBits, unitChoices, type UnitChoice, type BoxSize } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { inventoryProductsFolder, isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { Master, MasterRepositoryPort } from '../../domain/master.entity.js';
import { type ImageRef, type Move, type NewVariant, type Product, type ProductRepositoryPort, type ProductWrite, type StockEnginePort, type ProductPack } from '../../domain/product.entity.js';
import { locationPath, type Actor } from './masters.usecases.js';

export interface UserNames {
  find(ids: string[]): Promise<{ id: string; name: string }[]>;
}

export interface VariantInfo {
  productId: string;
  productName: string;
  archived: boolean;
  code: string;
  label: string;
  unit: string | null;
  gstPercent: number | null;
  costPrice: number | null;
  salePrice: number | null;
  /** The kind's own size, when one is filled in. */
  size: BoxSize | null;
  /** Prices are per this many pieces when set. */
  per: number;
  perName: string | null;
  /** Other units a quantity can be typed in. */
  choices: UnitChoice[];
}

export interface ProductDeps {
  products: ProductRepositoryPort;
  masters: MasterRepositoryPort;
  engine: StockEnginePort;
  storage: StoragePort;
  users: UserNames;
  audit: AuditPublicContract;
  now: () => Date;
  /** Uploaded pictures used outside products (damage entries), which must not be discarded. */
  pictureInUse?: ((publicId: string) => Promise<boolean>) | undefined;
}

const KIND_LABEL: Record<string, string> = {
  category: 'category',
  unit: 'unit',
  gst: 'GST slab',
  vendor: 'vendor',
  brand: 'brand',
  location: 'location',
};

/** What the price is for, and the other units a quantity of this kind can be typed in. */
function pricing(p: ProductDto, v: ProductDto['variants'][number], units: Master[]) {
  const priced = v.packs.find((x) => x.unitId === p.priceUnitId);
  return {
    per: v.priceSize,
    perName: priced?.name ?? null,
    choices: unitChoices(units.find((u) => u.id === p.unitId), units, v.packs),
  };
}

export class ProductService {
  constructor(private readonly d: ProductDeps) {}

  /* ── shaping ─────────────────────────────────────────────────────────── */

  private imageDto(i: ImageRef | null): ImageDto | null {
    if (!i) return null;
    const urls = this.d.storage.imageUrls(i.publicId);
    return { publicId: i.publicId, url: urls.url, thumbUrl: urls.thumbUrl, width: i.width, height: i.height };
  }

  async toDtos(products: Product[]): Promise<ProductDto[]> {
    const masterIds = new Map<string, Master | null>();
    const need = new Set<string>();
    for (const p of products) {
      for (const id of [p.categoryId, p.unitId, p.gstId, p.vendorId, ...p.variants.flatMap((v) => [v.brandId, ...(v.packs ?? []).map((x) => x.unitId)])]) {
        if (id) need.add(id);
      }
    }
    await Promise.all([...need].map(async (id) => masterIds.set(id, await this.d.masters.find(id))));
    const nameOf = (id: string | null) => (id ? (masterIds.get(id)?.name ?? null) : null);
    const levels = await this.d.engine.levels(products.flatMap((p) => p.variants.map((v) => v.id)));

    return products.map((p) => {
      const variants = p.variants.map((v) => ({
        id: v.id,
        code: v.code,
        brandId: v.brandId,
        brandName: nameOf(v.brandId),
        size: v.size,
        color: v.color,
        dimension: v.dimension,
        packs: (v.packs ?? []).map((x) => ({ unitId: x.unitId, name: nameOf(x.unitId) ?? 'pack', size: x.size })),
        priceSize: (v.packs ?? []).find((x) => x.unitId === p.priceUnitId)?.size ?? 1,
        thickness: v.thickness ?? null,
        length: v.length ?? null,
        width: v.width ?? null,
        height: v.height ?? null,
        sizeUnit: v.sizeUnit ?? 'ft',
        salePrice: v.salePrice,
        costPrice: v.costPrice,
        effectiveSalePrice: v.salePrice ?? p.salePrice,
        image: this.imageDto(v.image),
        archived: v.archived,
        onHand: levels.get(v.id)?.onHand ?? 0,
        reserved: levels.get(v.id)?.reserved ?? 0,
        free: (levels.get(v.id)?.onHand ?? 0) - (levels.get(v.id)?.reserved ?? 0),
      }));
      const total = variants.reduce((n, v) => n + v.onHand, 0);
      return {
        id: p.id,
        name: p.name,
        categoryId: p.categoryId,
        categoryName: nameOf(p.categoryId),
        unitId: p.unitId,
        unitName: nameOf(p.unitId),
        unitShort: p.unitId ? (masterIds.get(p.unitId)?.shortName ?? null) : null,
        gstId: p.gstId,
        gstPercent: p.gstId ? (masterIds.get(p.gstId)?.percent ?? null) : null,
        vendorId: p.vendorId,
        vendorName: nameOf(p.vendorId),
        minLevel: p.minLevel,
        salePrice: p.salePrice,
        costPrice: p.costPrice,
        image: this.imageDto(p.image),
        archived: p.archived,
        priceUnitId: p.priceUnitId ?? null,
        variants,
        onHand: total,
        level: inventoryLevelOf(total, p.minLevel),
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  }

  private async units(): Promise<Master[]> {
    return (await this.d.masters.list({ kind: 'unit', includeArchived: false }, { page: 1, pageSize: 500 })).items;
  }

  /* ── checks ──────────────────────────────────────────────────────────── */

  private async assertMaster(kind: MasterKind, id: string | null): Promise<void> {
    if (!id) return;
    const m = await this.d.masters.find(id);
    if (!m || m.kind !== kind) {
      throw AppError.badRequest(`Pick a valid ${KIND_LABEL[kind] ?? kind}.`);
    }
  }

  private image(input: ImageInputDto | null): ImageRef | null {
    if (!input) return null;
    if (!isInFolder(input.publicId, inventoryProductsFolder(this.d.storage.rootFolder))) {
      throw AppError.badRequest('That picture was not uploaded for a product.');
    }
    return {
      publicId: input.publicId,
      width: input.width ?? null,
      height: input.height ?? null,
      bytes: input.bytes ?? null,
    };
  }

  private async variant(
    v: Omit<VariantInputDto, 'openingQuantity' | 'image' | 'code'> & { code: string; image?: ImageInputDto | null | undefined },
  ): Promise<NewVariant> {
    await this.assertMaster('brand', v.brandId);
    return {
      ...(v.id ? { id: v.id } : {}),
      code: v.code,
      brandId: v.brandId,
      size: v.size,
      color: v.color,
      dimension: v.dimension,
      ...(v.packs !== undefined ? { packs: v.packs } : {}),
      ...(v.thickness !== undefined ? { thickness: v.thickness } : {}),
      ...(v.length !== undefined ? { length: v.length } : {}),
      ...(v.width !== undefined ? { width: v.width } : {}),
      ...(v.height !== undefined ? { height: v.height } : {}),
      ...(v.sizeUnit !== undefined ? { sizeUnit: v.sizeUnit } : {}),
      salePrice: v.salePrice,
      costPrice: v.costPrice,
      ...(v.image !== undefined ? { image: this.image(v.image) } : {}),
      ...(v.archived !== undefined ? { archived: v.archived } : {}),
    };
  }

  private async assertPacks(
    priceUnitId: string | null,
    unitId: string | null,
    kinds: { packs?: ProductPack[] | undefined; archived?: boolean | undefined }[],
  ): Promise<void> {
    const live = kinds.filter((v) => !v.archived);
    const stock = unitId ? await this.d.masters.find(unitId) : null;
    for (const v of live) {
      const ids = (v.packs ?? []).map((x) => x.unitId);
      if (new Set(ids).size !== ids.length) throw AppError.badRequest('Each pack can be listed once.');
      for (const id of ids) {
        await this.assertMaster('unit', id);
        const pack = await this.d.masters.find(id);
        if (id === unitId) throw AppError.badRequest('A pack must be a different unit from the one stock is counted in.');
        if (stock?.family && pack?.family === stock.family) {
          throw AppError.badRequest(`${pack.name} already converts to ${stock.name}, so it cannot also be a pack.`);
        }
      }
      if (priceUnitId && !ids.includes(priceUnitId)) throw AppError.badRequest('Every kind needs the pack that the price is for.');
    }
  }

  private unwrap(w: ProductWrite): Product {
    if (w.ok) return w.product;
    if (w.reason === 'NOT_FOUND') throw AppError.notFound('Product not found.');
    throw AppError.conflict(
      w.code ? `The code ${w.code} is already used by another variant.` : 'A variant code is already used.',
    );
  }

  private async requireProduct(id: string): Promise<Product> {
    const p = await this.d.products.find(id);
    if (!p) throw AppError.notFound('Product not found.');
    return p;
  }

  private async requireLocation(id: string): Promise<Master> {
    const loc = await this.d.masters.find(id);
    if (!loc || loc.kind !== 'location' || loc.archived) {
      throw AppError.badRequest('Pick an active location.');
    }
    return loc;
  }

  /* ── commands ────────────────────────────────────────────────────────── */

  async create(actor: Actor, body: CreateProductBodyDto): Promise<ProductDto> {
    await Promise.all([
      this.assertMaster('category', body.categoryId),
      this.assertMaster('unit', body.unitId),
      this.assertMaster('gst', body.gstId),
      this.assertMaster('vendor', body.vendorId),
    ]);
    await this.assertPacks(body.priceUnitId ?? null, body.unitId, body.variants);
    const opening = body.variants.some((v) => v.openingQuantity > 0);
    if (opening && body.openingLocationId) await this.requireLocation(body.openingLocationId);
    // A product with no kinds has no code to type: make one from its name, and try the next number if it is taken.
    const base = body.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'ITEM';
    let write: ProductWrite | null = null;
    for (let attempt = 1; attempt <= 25; attempt++) {
      const variants = await Promise.all(
        body.variants.map((v, i) =>
          this.variant({
            ...v,
            code: v.code ?? `${base}${body.variants.length > 1 ? `-${i + 1}` : ''}${attempt > 1 ? `-${attempt}` : ''}`,
          }),
        ),
      );
      write = await this.d.products.create({
        name: body.name,
        categoryId: body.categoryId,
        unitId: body.unitId,
        gstId: body.gstId,
        vendorId: body.vendorId,
        minLevel: body.minLevel,
        salePrice: body.salePrice,
        costPrice: body.costPrice,
        image: this.image(body.image),
        priceUnitId: body.priceUnitId ?? null,
        variants,
      });
      if (write.ok || body.variants.every((v) => v.code)) break;
    }
    const product = this.unwrap(write as ProductWrite);
    if (opening && body.openingLocationId) {
      // Variants come back in the order they were sent.
      for (const [i, v] of body.variants.entries()) {
        const made = product.variants[i];
        if (!made || v.openingQuantity <= 0) continue;
        await this.d.engine.applyMove({
          productId: product.id,
          variantId: made.id,
          type: 'OPENING',
          qty: v.openingQuantity,
          fromLocationId: null,
          toLocationId: body.openingLocationId,
          note: 'Opening stock',
          byId: actor.id,
          at: this.d.now(),
        });
      }
    }
    const [dto] = await this.toDtos([product]);
    await this.d.audit.record({
      actor,
      action: 'product.create',
      entity: 'product',
      entityId: product.id,
      entityLabel: product.name,
      after: dto,
    });
    return dto as ProductDto;
  }

  async update(actor: Actor | null, id: string, body: UpdateProductBodyDto): Promise<ProductDto> {
    const before = await this.requireProduct(id);
    await Promise.all([
      body.categoryId !== undefined ? this.assertMaster('category', body.categoryId) : undefined,
      body.unitId !== undefined ? this.assertMaster('unit', body.unitId) : undefined,
      body.gstId !== undefined ? this.assertMaster('gst', body.gstId) : undefined,
      body.vendorId !== undefined ? this.assertMaster('vendor', body.vendorId) : undefined,
    ]);
    if (body.variants) {
      const ids = new Set(before.variants.map((v) => v.id));
      for (const v of body.variants) {
        if (v.id && !ids.has(v.id)) throw AppError.badRequest('A variant does not belong to this product.');
      }
      if (body.variants.some((v) => !v.code)) throw AppError.badRequest('Every variant needs a code.');
      const codes = body.variants.map((v) => v.code);
      if (new Set(codes).size !== codes.length) throw AppError.badRequest('Two variants share a code.');
    }
    // What the product will look like: sizes and lengths that are not sent stay as they are.
    const sizes = new Map(before.variants.map((v) => [v.id, { length: v.length, width: v.width, packs: v.packs, archived: v.archived }]));
    for (const [i, v] of (body.variants ?? []).entries()) {
      const old = v.id ? sizes.get(v.id) : undefined;
      sizes.set(v.id ?? `new-${i}`, {
        length: v.length !== undefined ? v.length : old?.length,
        width: v.width !== undefined ? v.width : old?.width,
        packs: v.packs !== undefined ? v.packs : old?.packs,
        archived: v.archived ?? old?.archived ?? false,
      });
    }
    await this.assertPacks(body.priceUnitId !== undefined ? body.priceUnitId : (before.priceUnitId ?? null), body.unitId !== undefined ? body.unitId : before.unitId, [...sizes.values()]);
    const { variants, image, ...rest } = body;
    const plain = Object.entries(rest).filter(([, v]) => v !== undefined);
    const hadImages = [before.image?.publicId, ...before.variants.map((v) => v.image?.publicId)];
    const product = this.unwrap(
      await this.d.products.update(id, {
        ...Object.fromEntries(plain),
        ...(image !== undefined ? { image: this.image(image) } : {}),
        ...(variants ? { variants: await Promise.all(variants.map((v) => this.variant({ ...v, code: v.code ?? '' }))) } : {}),
      }),
    );
    // Pictures this save replaced or removed are no longer wanted: free the storage.
    const kept = new Set([product.image?.publicId, ...product.variants.map((v) => v.image?.publicId)].filter(Boolean));
    const dropped = hadImages.filter((x): x is string => !!x && !kept.has(x));
    await Promise.all(dropped.map((pid) => this.d.storage.deleteAsset(pid).catch(() => undefined)));
    const [after] = await this.toDtos([product]);
    const [was] = await this.toDtos([before]);
    const archiveChange = body.archived !== undefined && body.archived !== before.archived;
    await this.d.audit.record({
      actor,
      action: archiveChange ? (body.archived ? 'product.archive' : 'product.restore') : 'product.update',
      entity: 'product',
      entityId: id,
      entityLabel: product.name,
      before: was,
      after,
    });
    return after as ProductDto;
  }

  async count(actor: Actor, body: CountStockBodyDto): Promise<StockMoveDto | null> {
    const product = await this.d.products.findByVariantId(body.variantId);
    if (!product) throw AppError.notFound('Variant not found.');
    const productId = product.id;
    const loc = await this.requireLocation(body.locationId);
    const before = (await this.d.engine.quants([body.variantId])).find(
      (q) => q.locationId === body.locationId,
    )?.qty ?? 0;
    const out = await this.d.engine.count({
      productId,
      variantId: body.variantId,
      locationId: body.locationId,
      counted: body.counted,
      note: body.note,
      byId: actor.id,
      at: this.d.now(),
      requestId: body.requestId,
    });
    if (!out.ok) {
      throw AppError.conflict(
        out.reason === 'RESERVED'
          ? 'Some of this is promised to a sales order. Count at least that much, or cancel the delivery first.'
          : 'That count was already recorded.',
      );
    }
    const variant = product.variants.find((v) => v.id === body.variantId);
    await this.d.audit.record({
      actor,
      action: 'stock.count',
      entity: 'product',
      entityId: product.id,
      entityLabel: `${product.name} (${variant?.code ?? ''}) at ${await this.locationName(loc.id)}`,
      before: { quantity: before },
      after: { quantity: body.counted, note: body.note },
    });
    if (!out.move) return null;
    return (await this.moveDtos(product, [out.move]))[0] ?? null;
  }

  /* ── queries ─────────────────────────────────────────────────────────── */

  async get(id: string): Promise<ProductDto> {
    const [dto] = await this.toDtos([await this.requireProduct(id)]);
    return dto as ProductDto;
  }

  async list(q: ListProductsQueryDto): Promise<{ items: ProductDto[]; total: number }> {
    let ids: string[] | undefined;
    if (q.lowOnly) {
      const live = await this.d.products.listLive();
      const onHand = await this.d.engine.onHand(live.flatMap((p) => p.variants.map((v) => v.id)));
      const only = ids && new Set(ids);
      ids = live
        .filter((p) => !only || only.has(p.id))
        .filter((p) => {
          const total = p.variants.reduce((n, v) => n + (onHand.get(v.id) ?? 0), 0);
          return inventoryLevelOf(total, p.minLevel) !== 'OK';
        })
        .map((p) => p.id);
    }
    const { items, total } = await this.d.products.list(
      { search: q.search, categoryId: q.categoryId, includeArchived: q.includeArchived, ids },
      q,
    );
    return { items: await this.toDtos(items), total };
  }

  async catalog(search: string | undefined, limit: number, locationId?: string): Promise<CatalogVariantDto[]> {
    // At one location: only what has free stock there (so a move can only pick what can move).
    const here = locationId
      ? new Map((await this.d.engine.quantsAt(locationId)).map((q) => [q.variantId, q.qty - q.reserved]))
      : null;
    const needle = search?.trim().toLowerCase();
    const products = await this.toDtos(
      here
        ? await this.d.products.findByVariantIds([...here].filter(([, free]) => free > 0).map(([id]) => id))
        : await this.d.products.searchVariants(search, limit),
    );
    const units = await this.units();
    const out: CatalogVariantDto[] = [];
    for (const p of products) {
      for (const v of p.variants.filter((x) => !x.archived)) {
        if (here && !((here.get(v.id) ?? 0) > 0)) continue;
        if (here && needle) {
          const hay = [p.name, v.code, ...variantBits(v)].join(' ').toLowerCase();
          if (!hay.includes(needle)) continue;
        }
        const bits = variantBits(v);
        out.push({
          productId: p.id,
          variantId: v.id,
          code: v.code,
          label: bits.length > 0 ? `${p.name} · ${bits.join(' · ')}` : p.name,
          unit: p.unitShort,
          ...pricing(p, v, units),
          gstPercent: p.gstPercent,
          salePrice: v.effectiveSalePrice,
          onHand: v.onHand,
          free: v.free,
          costPrice: v.costPrice ?? p.costPrice,
          image: v.image ?? p.image,
          atLocation: here ? (here.get(v.id) ?? 0) : null,
        });
      }
    }
    return out.slice(0, limit);
  }

  /** Name, code, unit and GST of variants, for documents (orders, receipts). Archived ones are included. */
  async variantInfo(variantIds: string[]): Promise<Map<string, VariantInfo>> {
    const dtos = await this.toDtos(await this.d.products.findByVariantIds(variantIds));
    const units = await this.units();
    const out = new Map<string, VariantInfo>();
    for (const p of dtos) {
      for (const v of p.variants) {
        const bits = variantBits(v);
        out.set(v.id, {
          productId: p.id,
          productName: p.name,
          archived: p.archived || v.archived,
          code: v.code,
          label: bits.length > 0 ? `${p.name} · ${bits.join(' · ')}` : p.name,
          unit: p.unitShort,
          gstPercent: p.gstPercent,
          costPrice: v.costPrice ?? p.costPrice,
          salePrice: v.effectiveSalePrice,
          size: v.length ? { length: v.length, width: v.width ?? null, height: v.height ?? null, unit: v.sizeUnit ?? 'ft' } : null,
          ...pricing(p, v, units),
        });
      }
    }
    return out;
  }

  /**
   * The sizes of a variant that differ from it only in length (itself included): a leftover of any of
   * them is the same material.
   */
  async sameKind(variantId: string): Promise<string[]> {
    const p = await this.d.products.findByVariantId(variantId);
    const chosen = p?.variants.find((v) => v.id === variantId);
    if (!p || !chosen) return [variantId];
    return p.variants
      .filter((v) => v.brandId === chosen.brandId && v.color === chosen.color && v.dimension === chosen.dimension && (v.thickness ?? null) === (chosen.thickness ?? null) && (v.height ?? null) === (chosen.height ?? null))
      .map((v) => v.id);
  }

  async colors(): Promise<string[]> {
    return this.d.products.colors();
  }

  async stockAt(productId: string): Promise<StockAtLocationDto[]> {
    const p = await this.requireProduct(productId);
    const quants = await this.d.engine.quants(p.variants.map((v) => v.id));
    const code = new Map(p.variants.map((v) => [v.id, v.code]));
    const dtos = await Promise.all(
      quants.map(async (q) => ({
        variantId: q.variantId,
        variantCode: code.get(q.variantId) ?? '',
        locationId: q.locationId,
        location: await this.locationName(q.locationId),
        quantity: q.qty,
      })),
    );
    return dtos.sort((a, b) => a.location.localeCompare(b.location) || a.variantCode.localeCompare(b.variantCode));
  }

  async moves(productId: string, page: { page: number; pageSize: number }, opts?: { totalOnly?: boolean }) {
    const p = await this.requireProduct(productId);
    const { items, total } = await this.d.engine.listMoves(productId, page, opts);
    return { items: await this.moveDtos(p, items), total };
  }

  uploadTicket() {
    return this.d.storage.signImageUpload(inventoryProductsFolder(this.d.storage.rootFolder));
  }

  /** A picture was uploaded in the form and then removed or the form was cancelled: delete it, unless a product already uses it. */
  async discardUpload(publicId: string): Promise<void> {
    if (!isInFolder(publicId, inventoryProductsFolder(this.d.storage.rootFolder))) {
      throw AppError.badRequest('That picture was not uploaded for a product.');
    }
    if ((await this.d.products.imageInUse(publicId)) || (await this.d.pictureInUse?.(publicId))) throw AppError.conflict('That picture is already in use.');
    await this.d.storage.deleteAsset(publicId);
  }

  async locationName(id: string): Promise<string> {
    const loc = await this.d.masters.find(id);
    return loc ? locationPath(this.d.masters, loc) : '?';
  }

  private async moveDtos(p: Product, moves: Move[]): Promise<StockMoveDto[]> {
    const names = new Map(
      (await this.d.users.find([...new Set(moves.map((m) => m.byId).filter((x): x is string => !!x))])).map(
        (u) => [u.id, u.name],
      ),
    );
    const code = new Map(p.variants.map((v) => [v.id, v.code]));
    return Promise.all(
      moves.map(async (m) => ({
        id: m.id,
        productId: m.productId,
        variantId: m.variantId,
        variantCode: code.get(m.variantId) ?? null,
        type: m.type,
        quantity: m.qty,
        fromLocation: m.fromLocationId ? await this.locationName(m.fromLocationId) : null,
        toLocation: m.toLocationId ? await this.locationName(m.toLocationId) : null,
        balanceAfter: m.balanceAfter,
        note: m.note,
        by: m.byId ? { id: m.byId, name: names.get(m.byId) ?? 'Staff' } : null,
        at: m.at.toISOString(),
      })),
    );
  }
}
