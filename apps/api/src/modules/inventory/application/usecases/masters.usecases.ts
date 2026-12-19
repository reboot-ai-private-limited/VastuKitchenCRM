import type {
  CreateMasterBodyDto,
  ListMastersQueryDto,
  MasterDto,
  UpdateMasterBodyDto,
} from '@vastu/contracts';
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

/** Shapes a master for the wire; a location gets its full name (`MAIN/Rack 1`). */
export async function toMasterDtos(
  repo: MasterRepositoryPort,
  rows: Master[],
): Promise<MasterDto[]> {
  const shortOf = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.warehouseId).filter((v): v is string => !!v))) {
    const wh = await repo.find(id);
    if (wh) shortOf.set(id, wh.shortName ?? wh.name);
  }
  return rows.map((m) => ({
    id: m.id,
    kind: m.kind,
    name: m.name,
    shortName: m.shortName,
    address: m.address,
    percent: m.percent,
    gstin: m.gstin,
    phone: m.phone,
    warehouseId: m.warehouseId,
    locationType: m.locationType,
    fullName:
      m.kind === 'location' && m.warehouseId
        ? `${shortOf.get(m.warehouseId) ?? '?'}/${m.name}`
        : null,
    archived: m.archived,
    updatedAt: m.updatedAt.toISOString(),
  }));
}

function unwrap(w: MasterWrite, kind: string): Master {
  if (w.ok) return w.master;
  if (w.reason === 'NOT_FOUND') throw AppError.notFound('That entry was not found.');
  throw AppError.conflict(`That ${LABEL[kind] ?? 'entry'} already exists.`);
}

export class CreateMasterUseCase {
  constructor(
    private readonly repo: MasterRepositoryPort,
    private readonly audit: AuditPublicContract,
  ) {}

  async execute(actor: Actor, body: CreateMasterBodyDto): Promise<Master> {
    let warehouseId: string | null = null;
    if (body.kind === 'location') {
      const wh = await this.repo.find(body.warehouseId);
      if (!wh || wh.kind !== 'warehouse' || wh.archived) {
        throw AppError.badRequest('Pick an active warehouse for this location.');
      }
      warehouseId = wh.id;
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
        locationType: body.kind === 'location' ? (body.locationType ?? 'INTERNAL') : null,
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
  ) {}

  async execute(actor: Actor, id: string, body: UpdateMasterBodyDto): Promise<Master> {
    const before = await this.repo.find(id);
    if (!before) throw AppError.notFound('That entry was not found.');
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
