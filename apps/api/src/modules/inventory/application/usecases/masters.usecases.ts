import { type CreateMasterBodyDto, type ListMastersQueryDto, type MasterDto, type UpdateMasterBodyDto, type UnitFamily } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { AuditPublicContract } from '@/modules/audit/audit.public.js';
import type { Master, MasterPatch, MasterRepositoryPort, MasterWrite } from '../../domain/master.entity.js';

export interface Actor {
  id: string;
  role: string;
}

const LABEL: Record<string, string> = {
  warehouse: 'warehouse',
  location: 'location',
  gst: 'GST slab',
  unit: 'unit',
  vendor: 'vendor',
  brand: 'brand',
  category: 'category',
};

/** A location's whole path (`MAIN/Stock/Rack 1`): its warehouse's short name, then each place it sits inside. */
export async function locationPath(
  repo: MasterRepositoryPort,
  m: Master,
  cache: Map<string, Master | null> = new Map(),
): Promise<string> {
  const get = async (id: string) => {
    if (!cache.has(id)) cache.set(id, await repo.find(id));
    return cache.get(id) ?? null;
  };
  const names = [m.name];
  let up = m.parentId ?? null;
  for (let depth = 0; up && depth < 10; depth += 1) {
    const p = await get(up);
    if (!p) break;
    names.unshift(p.name);
    up = p.parentId ?? null;
  }
  const wh = m.warehouseId ? await get(m.warehouseId) : null;
  return [wh?.shortName ?? wh?.name ?? '?', ...names].join('/');
}

/** Shapes a master for the wire; a location gets its full path (`MAIN/Stock/Rack 1`). */
export async function toMasterDtos(
  repo: MasterRepositoryPort,
  rows: Master[],
): Promise<MasterDto[]> {
  const cache = new Map<string, Master | null>();
  const out: MasterDto[] = [];
  for (const m of rows) {
    out.push({
      id: m.id,
      kind: m.kind,
      name: m.name,
      shortName: m.shortName,
      address: m.address,
      percent: m.percent,
      gstin: m.gstin,
      phone: m.phone,
      warehouseId: m.warehouseId,
      parentId: m.parentId ?? null,
      locationType: m.locationType,
      cutType: m.cutType ?? null,
      family: m.family ?? null,
      factor: m.factor ?? null,
      fullName: m.kind === 'location' && m.warehouseId ? await locationPath(repo, m, cache) : null,
      archived: m.archived,
      updatedAt: m.updatedAt.toISOString(),
    });
  }
  return out;
}

function unwrap(w: MasterWrite, kind: string): Master {
  if (w.ok) return w.master;
  if (w.reason === 'NOT_FOUND') throw AppError.notFound('That entry was not found.');
  throw AppError.conflict(`That ${LABEL[kind] ?? 'entry'} already exists.`);
}

/** A unit in a family says how big it is; one outside any family has no size. */
function assertFamily(family: UnitFamily | null, factor: number | null) {
  if (!!family !== !!factor) throw AppError.badRequest('A unit in a family needs a size, and only such a unit has one.');
  return { family, factor };
}

export class CreateMasterUseCase {
  constructor(
    private readonly repo: MasterRepositoryPort,
    private readonly audit: AuditPublicContract,
  ) {}

  async execute(actor: Actor, body: CreateMasterBodyDto): Promise<Master> {
    let warehouseId: string | null = null;
    let parentId: string | null = null;
    if (body.kind === 'location') {
      const parent = await this.repo.find(body.parentId);
      if (!parent || parent.archived || (parent.kind !== 'warehouse' && parent.kind !== 'location')) {
        throw AppError.badRequest('Pick an active warehouse or location to put this one inside.');
      }
      warehouseId = parent.kind === 'warehouse' ? parent.id : parent.warehouseId;
      parentId = parent.kind === 'location' ? parent.id : null;
    }
    const master = unwrap(
      await this.repo.create({
        kind: body.kind,
        name: body.name,
        shortName: 'shortName' in body ? body.shortName : null,
        address: 'address' in body ? body.address : null,
        percent: 'percent' in body ? body.percent : null,
        gstin: 'gstin' in body ? body.gstin : null,
        phone: 'phone' in body ? body.phone : null,
        warehouseId,
        parentId,
        locationType: body.kind === 'location' ? (body.locationType ?? 'INTERNAL') : null,
        cutType: body.kind === 'unit' ? (body.cutType ?? null) : null,
        ...(body.kind === 'unit' ? assertFamily(body.family ?? null, body.factor ?? null) : {}),
      }),
      body.kind,
    );
    await this.audit.record({
      actor,
      action: 'master.create',
      entity: body.kind,
      entityId: master.id,
      entityLabel: master.name,
      after: master,
    });
    return master;
  }
}

export class UpdateMasterUseCase {
  constructor(
    private readonly repo: MasterRepositoryPort,
    private readonly audit: AuditPublicContract,
    /** A unit's cutting changed: its products follow. Answers with those left alone. */
    private readonly unitCutting?: (actor: Actor, unitId: string) => Promise<string[]>,
  ) {}

  async execute(actor: Actor, id: string, body: UpdateMasterBodyDto): Promise<Master & { leftAlone?: string[] }> {
    const before = await this.repo.find(id);
    if (!before) throw AppError.notFound('That entry was not found.');
    if (before.kind === 'unit' && (body.family !== undefined || body.factor !== undefined)) {
      assertFamily(body.family !== undefined ? body.family : (before.family ?? null), body.family === null ? null : body.factor !== undefined ? body.factor : (before.factor ?? null));
    }
    const master = unwrap(await this.repo.update(id, Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as MasterPatch), before.kind);
    const archiveChange = body.archived !== undefined && body.archived !== before.archived;
    await this.audit.record({
      actor,
      action: archiveChange ? (body.archived ? 'master.archive' : 'master.restore') : 'master.update',
      entity: before.kind,
      entityId: id,
      entityLabel: master.name,
      before,
      after: master,
    });
    if (before.kind === 'unit' && body.cutType !== undefined && (before.cutType ?? null) !== body.cutType) {
      return { ...master, leftAlone: (await this.unitCutting?.(actor, id)) ?? [] };
    }
    return master;
  }
}

export class ListMastersUseCase {
  constructor(private readonly repo: MasterRepositoryPort) {}

  async execute(q: ListMastersQueryDto) {
    const { items, total } = await this.repo.list(
      {
        kind: q.kind,
        includeArchived: q.includeArchived,
        warehouseId: q.warehouseId,
        search: q.search,
      },
      q,
    );
    return { items: await toMasterDtos(this.repo, items), total };
  }
}
