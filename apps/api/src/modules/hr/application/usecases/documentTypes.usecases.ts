import type { HrDocTypeDto, SaveHrDocTypeBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { DocTypeRepositoryPort, HrAuditPort } from '../../domain/ports.js';

/** The master list of document kinds HR keeps for each person. */
export class DocumentTypeUseCases {
  constructor(
    private readonly types: DocTypeRepositoryPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  list(): Promise<HrDocTypeDto[]> {
    return this.types.list();
  }

  private async clash(name: string, exceptId: string | null) {
    const same = (await this.types.list()).find((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== exceptId);
    if (same) throw AppError.conflict(`There is already a document called ${same.name}.`);
  }

  async create(actorId: string, input: SaveHrDocTypeBodyDto): Promise<HrDocTypeDto> {
    await this.clash(input.name, null);
    const order = Math.max(0, ...(await this.types.list()).filter((t) => !t.custom).map((t) => t.order)) + 1;
    const t = await this.types.create({ ...input, custom: false, order });
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'documentType', entityId: t.id, action: 'CREATED', before: null, after: { name: t.name }, note: null });
    return t;
  }

  /** "Other" keeps its typed-name behaviour; only its limits and whether it is on can change. */
  async update(actorId: string, id: string, input: SaveHrDocTypeBodyDto): Promise<HrDocTypeDto> {
    const current = await this.types.find(id);
    if (!current) throw AppError.notFound('No such document type.');
    if (!current.custom) await this.clash(input.name, id);
    const patch = current.custom
      ? { minImages: input.minImages, maxImages: input.maxImages, active: input.active }
      : { ...input };
    const t = await this.types.update(id, patch);
    if (!t) throw AppError.notFound('No such document type.');
    await this.audit.record({ at: this.clock.now(), actorId, entity: 'documentType', entityId: id, action: 'UPDATED', before: { name: current.name }, after: { name: t.name }, note: null });
    return t;
  }
}
