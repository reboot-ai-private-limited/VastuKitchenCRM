import { OPS_STAGE_ROLE } from '@vastu/contracts';
import type {
  OpsCardDto,
  OpsMediaDto,
  OpsMoneyDto,
  OpsProjectDto,
  OpsStageDto,
  OpsStageKey,
} from '@vastu/contracts';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { OpsMedia, OpsRecord, OpsStage } from '../../domain/ops.entity.js';
import { currentStage, healthOf, overallHealth, slipsOf } from '../../domain/ops.rules.js';
import type {
  ActorRef,
  DirectoryUser,
  ProjectBasics,
  UserDirectoryPort,
} from '../../domain/ports.js';
import { canActOn, canRemoveFile, canRemoveRequirementMedia, canSeePayment } from './opsAccess.js';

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
    const users = await this.users(
      peopleIn([record]).concat(project.customerId, project.memberIds),
    );
    const names = new Map([...users].map(([id, u]) => [id, u.name]));
    const who = (id: string | null): Person =>
      id ? { id, name: names.get(id) ?? 'Someone' } : null;
    const teamOf = (key: OpsStageKey) => teamFor(project, users, key);
    const today = this.today();
    const money = canSeePayment(actor);
    const visible = visibleStages(record, money);
    const current = visibleCurrent(record, money);

    return {
      fromTodos: record.fromTodos ?? false,
      projectId: project.id,
      projectName: project.name,
      customer: { name: names.get(project.customerId) ?? 'Customer' },
      siteAddress: project.siteAddress,
      currentStage: current?.key ?? null,
      health: overallHealth({ ...record, stages: visible }, today),
      stages: visible.map((s): OpsStageDto => ({
        key: s.key,
        status: s.status,
        owner: teamOf(s.key).find((m) => m.lead) ?? null,
        team: teamOf(s.key),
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
          files: i.files.map((f) =>
            this.media(f, canRemoveFile(actor, record, project, s.key, f.byId)),
          ),
        })),
        forecastChanges: s.forecastChanges.map((c) => ({
          from: c.from,
          to: c.to,
          reason: c.reason,
          by: who(c.byId),
          at: c.at.toISOString(),
        })),
        canAct: canActOn(actor, record, project, s.key),
      })),
      requirements: record.requirements.map((q) => ({
        id: q.id,
        text: q.text,
        media: q.media.map((m) =>
          this.media(m, canRemoveRequirementMedia(actor, record, project, q.raisedById, m.byId)),
        ),
        status: q.status,
        raisedBy: who(q.raisedById),
        raisedAt: q.raisedAt.toISOString(),
        resolvedBy: who(q.resolvedById),
        resolvedAt: q.resolvedAt?.toISOString() ?? null,
        resolution: q.resolution,
      })),
      money: money ? this.money(actor, record, project, who) : null,
      startedAt: record.startedAt.toISOString(),
      startedBy: who(record.startedById),
    };
  }

  private money(
    actor: ActorRef,
    record: OpsRecord,
    project: ProjectBasics,
    who: (id: string | null) => Person,
  ): OpsMoneyDto {
    const paid = record.payments.reduce((sum, p) => sum + p.amount, 0);
    const pay = record.stages.find((s) => s.key === 'PAYMENT');
    return {
      orderValue: project.value,
      extras: chargesOf(record),
      paid,
      balance: project.value === null ? null : project.value + chargesOf(record) - paid,
      payments: record.payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        mode: p.mode,
        paidOn: p.paidOn,
        reference: p.reference,
        note: p.note,
        by: who(p.byId),
        at: p.at.toISOString(),
      })),
      clearedForDispatch:
        pay?.status === 'DONE' && pay.doneAt
          ? { by: who(pay.doneById), at: pay.doneAt.toISOString(), note: pay.note }
          : null,
      canEdit: canActOn(actor, record, project, 'PAYMENT'),
    };
  }

  async cards(
    actor: ActorRef,
    rows: Array<{ record: OpsRecord; project: ProjectBasics }>,
  ): Promise<OpsCardDto[]> {
    const users = await this.users(
      rows.flatMap(({ project }) => [project.customerId, ...project.memberIds]),
    );
    const names = new Map([...users].map(([id, u]) => [id, u.name]));
    const today = this.today();
    const money = canSeePayment(actor);
    return rows.map(({ record, project }) => {
      const cur = visibleCurrent(record, money);
      return {
        projectId: project.id,
        projectName: project.name,
        customerName: names.get(project.customerId) ?? 'Customer',
        currentStage: cur?.key ?? null,
        owner: cur ? (teamFor(project, users, cur.key).find((m) => m.lead) ?? null) : null,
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

  media(m: OpsMedia, canRemove = false): OpsMediaDto {
    return { ...this.urls(m), canRemove };
  }

  private urls(m: OpsMedia): OpsMediaDto {
    if (m.kind === 'IMAGE') {
      const u = this.storage.imageUrls(m.publicId);
      return {
        ...base(m),
        url: u.url,
        thumbUrl: u.thumbUrl,
        previewUrl: u.url,
        downloadUrl: u.url,
      };
    }
    if (m.kind === 'VIDEO' || m.kind === 'AUDIO') {
      const u = this.storage.videoUrls(m.publicId);
      return {
        ...base(m),
        url: u.url,
        thumbUrl: m.kind === 'VIDEO' ? u.thumbUrl : null,
        previewUrl: null,
        downloadUrl: u.url,
      };
    }
    const u = this.storage.fileUrls(m.publicId, 'FILE', {
      resourceType: m.resourceType === 'video' ? null : m.resourceType,
      format: m.format,
    });
    return {
      ...base(m),
      url: u.url,
      thumbUrl: u.thumbUrl,
      previewUrl: u.previewUrl ?? null,
      downloadUrl: u.downloadUrl,
    };
  }

  private async users(ids: string[]): Promise<Map<string, DirectoryUser>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    return new Map((await this.directory.find(unique)).map((u) => [u.id, u]));
  }
}

/** The project's people from this stage's department, lead first. Handover is the sales team's. */
function teamFor(
  project: ProjectBasics,
  users: Map<string, DirectoryUser>,
  key: OpsStageKey,
): Array<{ id: string; name: string; lead: boolean }> {
  const role = OPS_STAGE_ROLE[key];
  return project.memberIds
    .map((id) => users.get(id))
    .filter((u): u is DirectoryUser => u !== undefined && u.role === role)
    .map((u) => ({ id: u.id, name: u.name, lead: project.leadIds.includes(u.id) }))
    .sort((a, b) => Number(b.lead) - Number(a.lead));
}

const base = (m: OpsMedia) => ({
  canRemove: false,
  kind: m.kind,
  publicId: m.publicId,
  fileName: m.fileName,
  format: m.format ?? m.fileName?.split('.').pop()?.toLowerCase() ?? null,
  durationSec: m.durationSec,
});

const chargesOf = (record: OpsRecord) =>
  (record.charges ?? []).reduce((sum, c) => sum + c.amount, 0);

/** Without money rights the PAYMENT stage is not there at all. */
export function visibleStages(record: OpsRecord, money: boolean): OpsStage[] {
  return money ? record.stages : record.stages.filter((s) => s.key !== 'PAYMENT');
}

/**
 * The stage the job is "at", as this viewer may know it. Someone who must not see money sees a
 * job waiting on payment as waiting on Dispatch.
 */
export function visibleCurrent(record: OpsRecord, money: boolean): OpsStage | null {
  const cur = currentStage(record);
  if (!cur || money || cur.key !== 'PAYMENT') return cur;
  return record.stages.find((s) => s.key === ('DISPATCH' satisfies OpsStageKey)) ?? null;
}

function peopleIn(records: OpsRecord[]): string[] {
  const ids: string[] = [];
  for (const r of records) {
    ids.push(r.startedById);
    for (const s of r.stages) {
      if (s.doneById) ids.push(s.doneById);
      for (const c of s.forecastChanges) ids.push(c.byId);
      for (const i of s.items) if (i.doneById) ids.push(i.doneById);
    }
    for (const p of r.payments) ids.push(p.byId);
    for (const q of r.requirements) {
      ids.push(q.raisedById);
      if (q.resolvedById) ids.push(q.resolvedById);
    }
  }
  return ids;
}
