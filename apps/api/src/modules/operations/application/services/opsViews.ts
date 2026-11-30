import type {
  OpsCardDto,
  OpsMediaDto,
  OpsProjectDto,
  OpsStageDto,
  OpsStageKey,
} from '@vastu/contracts';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { OpsMedia, OpsRecord, OpsStage } from '../../domain/ops.entity.js';
import { currentStage, healthOf, overallHealth, slipsOf } from '../../domain/ops.rules.js';
import type { ActorRef, ProjectBasics, UserDirectoryPort } from '../../domain/ports.js';
import { canActOn, canSeePayment } from './opsAccess.js';

type Person = { id: string; name: string } | null;

/** Builds what the API returns, with names, file URLs and the payment redaction applied. */
export class OpsViewBuilder {
  constructor(
    private readonly directory: UserDirectoryPort,
    private readonly storage: StoragePort,
    private readonly today: () => string,
  ) {}

  async project(
    actor: ActorRef,
    record: OpsRecord,
    project: ProjectBasics,
  ): Promise<OpsProjectDto> {
    const names = await this.names(peopleIn([record]).concat(project.customerId));
    const who = (id: string | null): Person =>
      id ? { id, name: names.get(id) ?? 'Someone' } : null;
    const today = this.today();
    const money = canSeePayment(actor);
    const visible = visibleStages(record, money);
    const current = visibleCurrent(record, money);

    return {
      projectId: project.id,
      projectName: project.name,
      customer: { name: names.get(project.customerId) ?? 'Customer' },
      siteAddress: project.siteAddress,
      currentStage: current?.key ?? null,
      health: overallHealth({ ...record, stages: visible }, today),
      stages: visible.map((s): OpsStageDto => ({
        key: s.key,
        status: s.status,
        owner: who(s.ownerId),
        forecastOn: s.forecastOn,
        slips: slipsOf(s),
        health: healthOf(s, today),
        startedAt: s.startedAt?.toISOString() ?? null,
        doneAt: s.doneAt?.toISOString() ?? null,
        doneBy: who(s.doneById),
        note: s.note,
        items: s.items.map((i) => ({
          key: i.key,
          done: i.done,
          doneAt: i.doneAt?.toISOString() ?? null,
          doneBy: who(i.doneById),
          files: i.files.map((f) => this.media(f)),
        })),
        forecastChanges: s.forecastChanges.map((c) => ({
          from: c.from,
          to: c.to,
          reason: c.reason,
          by: who(c.byId),
          at: c.at.toISOString(),
        })),
        payment:
          money && s.payment
            ? {
                amount: s.payment.amount,
                mode: s.payment.mode,
                note: s.payment.note,
                by: who(s.payment.byId),
                at: s.payment.at.toISOString(),
              }
            : null,
        canAct: canActOn(actor, record, project, s.key),
      })),
      requirements: record.requirements.map((q) => ({
        id: q.id,
        text: q.text,
        media: q.media.map((m) => this.media(m)),
        status: q.status,
        raisedBy: who(q.raisedById),
        raisedAt: q.raisedAt.toISOString(),
        resolvedBy: who(q.resolvedById),
        resolvedAt: q.resolvedAt?.toISOString() ?? null,
        resolution: q.resolution,
      })),
      startedAt: record.startedAt.toISOString(),
      startedBy: who(record.startedById),
    };
  }

  async cards(
    actor: ActorRef,
    rows: Array<{ record: OpsRecord; project: ProjectBasics }>,
  ): Promise<OpsCardDto[]> {
    const names = await this.names(
      rows.flatMap(({ record, project }) => [
        project.customerId,
        ...record.stages.map((s) => s.ownerId).filter((x): x is string => x !== null),
      ]),
    );
    const today = this.today();
    const money = canSeePayment(actor);
    return rows.map(({ record, project }) => {
      const cur = visibleCurrent(record, money);
      return {
        projectId: project.id,
        projectName: project.name,
        customerName: names.get(project.customerId) ?? 'Customer',
        currentStage: cur?.key ?? null,
        owner: cur?.ownerId ? { id: cur.ownerId, name: names.get(cur.ownerId) ?? 'Someone' } : null,
        forecastOn: cur?.forecastOn ?? null,
        slips: cur ? slipsOf(cur) : 0,
        health: cur ? healthOf(cur, today) : 'DONE',
        openRequirements: record.requirements.filter((q) => q.status === 'OPEN').length,
        itemsDone: cur?.items.filter((i) => i.done).length ?? 0,
        itemsTotal: cur?.items.length ?? 0,
        mine: cur ? canActOn(actor, record, project, cur.key) && cur.status === 'ACTIVE' : false,
      };
    });
  }

  media(m: OpsMedia): OpsMediaDto {
    if (m.kind === 'IMAGE') {
      const u = this.storage.imageUrls(m.publicId);
      return { ...base(m), url: u.url, thumbUrl: u.thumbUrl, downloadUrl: u.url };
    }
    if (m.kind === 'VIDEO' || m.kind === 'AUDIO') {
      const u = this.storage.videoUrls(m.publicId);
      return {
        ...base(m),
        url: u.url,
        thumbUrl: m.kind === 'VIDEO' ? u.thumbUrl : null,
        downloadUrl: u.url,
      };
    }
    const u = this.storage.fileUrls(m.publicId, 'FILE', {
      resourceType: m.resourceType === 'video' ? null : m.resourceType,
      format: m.format,
    });
    return { ...base(m), url: u.url, thumbUrl: u.thumbUrl, downloadUrl: u.downloadUrl };
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    return new Map((await this.directory.find(unique)).map((u) => [u.id, u.name]));
  }
}

const base = (m: OpsMedia) => ({
  kind: m.kind,
  publicId: m.publicId,
  fileName: m.fileName,
  durationSec: m.durationSec,
});

/** Without money rights the PAYMENT stage is not there at all. */
function visibleStages(record: OpsRecord, money: boolean): OpsStage[] {
  return money ? record.stages : record.stages.filter((s) => s.key !== 'PAYMENT');
}

/**
 * The stage the job is "at", as this viewer may know it. Someone who must not see money sees a
 * job waiting on payment as waiting on Dispatch.
 */
function visibleCurrent(record: OpsRecord, money: boolean): OpsStage | null {
  const cur = currentStage(record);
  if (!cur || money || cur.key !== 'PAYMENT') return cur;
  return record.stages.find((s) => s.key === ('DISPATCH' satisfies OpsStageKey)) ?? null;
}

function peopleIn(records: OpsRecord[]): string[] {
  const ids: string[] = [];
  for (const r of records) {
    ids.push(r.startedById);
    for (const s of r.stages) {
      if (s.ownerId) ids.push(s.ownerId);
      if (s.doneById) ids.push(s.doneById);
      if (s.payment) ids.push(s.payment.byId);
      for (const c of s.forecastChanges) ids.push(c.byId);
      for (const i of s.items) if (i.doneById) ids.push(i.doneById);
    }
    for (const q of r.requirements) {
      ids.push(q.raisedById);
      if (q.resolvedById) ids.push(q.resolvedById);
    }
  }
  return ids;
}
