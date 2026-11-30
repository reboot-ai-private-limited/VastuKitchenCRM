import {
  AFTER_CLEARANCE_ROLES,
  OPS_STAGE_LABEL,
  OPS_STAGE_ROLE,
  OPS_STAGES,
  type OpsStageKey,
} from '@vastu/contracts';
import type { OpsRecord, OpsStage } from '../../domain/ops.entity.js';
import { slipsOf, stageOf } from '../../domain/ops.rules.js';
import type {
  Alert,
  AlertSenderPort,
  ProjectBasics,
  UserDirectoryPort,
} from '../../domain/ports.js';

const ref = (projectId: string) => ({ kind: 'OPS' as const, id: projectId });

/**
 * Who hears about what. A stage with an owner alerts the owner; without one, the whole department.
 * Payment news only ever goes to roles that may see money (Accounts, Sales, Admin).
 */
export class OpsAlerts {
  constructor(
    private readonly sender: AlertSenderPort,
    private readonly directory: UserDirectoryPort,
  ) {}

  async started(project: ProjectBasics, record: OpsRecord, byId: string): Promise<void> {
    const to = await this.stagePeople(project, record, stageOf(record, 'FINAL_ESTIMATE'));
    await this.send([...to, ...project.memberIds], byId, {
      type: 'OPS_STARTED',
      title: 'Sent to production',
      body: `${project.name} is in production. First: the final estimate / BOQ, then the production lists.`,
      ref: ref(project.id),
      dedupeKey: `ops-started:${project.id}`,
    });
  }

  /** Stages that just became workable. */
  async stagesOpened(
    project: ProjectBasics,
    record: OpsRecord,
    keys: OpsStageKey[],
    byId: string,
  ): Promise<void> {
    for (const key of keys) {
      const stage = stageOf(record, key);
      const people = await this.stagePeople(project, record, stage);
      if (key === 'PAYMENT') {
        // Factory packed it: the salesperson collects, Accounts records it.
        const sales = await this.salesMembers(project);
        await this.send([...people, ...sales, ...(await this.directory.activeAdminIds())], byId, {
          type: 'OPS_READY_FOR_PAYMENT',
          title: 'Ready for dispatch: collect payment',
          body: `${project.name} is packed. Ask the customer for payment so it can be dispatched.`,
          ref: ref(project.id),
          dedupeKey: `ops-ready-payment:${project.id}`,
        });
        continue;
      }
      const extra = key === 'HANDOVER' ? project.memberIds : [];
      // Nobody from that team on the project yet: the heads were told above; Admins hear too.
      const unstaffed = !(await this.hasTeam(project, key));
      await this.send(
        [...people, ...extra, ...(unstaffed ? await this.directory.activeAdminIds() : [])],
        byId,
        {
          type: 'OPS_STAGE_READY',
          title: unstaffed
            ? `${OPS_STAGE_LABEL[key]}: ready, but nobody is assigned`
            : `${OPS_STAGE_LABEL[key]}: ready to start`,
          body:
            key === 'DISPATCH'
              ? `${project.name} is ready to dispatch.`
              : `${project.name} is ready for ${OPS_STAGE_LABEL[key].toLowerCase()}.`,
          ref: ref(project.id),
          dedupeKey: `ops-ready:${project.id}:${key}`,
        },
      );
    }
  }

  private async hasTeam(project: ProjectBasics, key: OpsStageKey): Promise<boolean> {
    const role = OPS_STAGE_ROLE[key];
    return (await this.directory.find(project.memberIds)).some((u) => u.active && u.role === role);
  }

  async paymentCleared(project: ProjectBasics, byId: string): Promise<void> {
    await this.send(
      [...(await this.salesMembers(project)), ...(await this.directory.activeAdminIds())],
      byId,
      {
        type: 'OPS_PAYMENT_CLEARED',
        title: 'Cleared for dispatch',
        body: `${project.name} is cleared for dispatch by Accounts.`,
        ref: ref(project.id),
        dedupeKey: `ops-paid:${project.id}`,
      },
    );
  }

  /** A receipt was recorded: the Admins and the salesperson (money roles only) hear the figures. */
  async paymentReceived(project: ProjectBasics, summary: string, byId: string): Promise<void> {
    await this.send(
      [...(await this.salesMembers(project)), ...(await this.directory.activeAdminIds())],
      byId,
      {
        type: 'OPS_PAYMENT_RECEIVED',
        title: 'Payment received',
        body: `${project.name}: ${summary}`,
        ref: ref(project.id),
      },
    );
  }

  /** Every move of a forecast: Admins, the stage's people and the next stage's people. */
  async forecastChanged(
    project: ProjectBasics,
    record: OpsRecord,
    stage: OpsStage,
    from: string,
    reason: string,
    byId: string,
  ): Promise<void> {
    const next = nextStage(record, stage.key);
    const to = [
      ...(await this.directory.activeAdminIds()),
      ...(await this.stagePeople(project, record, stage)),
      ...(next ? await this.stagePeople(project, record, next) : []),
    ];
    const n = slipsOf(stage);
    await this.send(to, byId, {
      type: 'OPS_FORECAST_CHANGED',
      title: `${OPS_STAGE_LABEL[stage.key]} date moved${n > 1 ? ` (${n}×)` : ''}`,
      body: `${project.name}: ${from} → ${stage.forecastOn ?? '?'}. Reason: ${reason}`,
      ref: ref(project.id),
      dedupeKey: `ops-forecast:${project.id}:${stage.key}:${stage.forecastChanges.length}`,
    });
  }

  /** A stage past its forecast and not done: once per stage per day. */
  async overdue(
    project: ProjectBasics,
    record: OpsRecord,
    stage: OpsStage,
    today: string,
  ): Promise<number> {
    const to = [
      ...(await this.stagePeople(project, record, stage)),
      ...(await this.directory.activeAdminIds()),
      // The people the customer deals with: the salesperson and the designer.
      ...(await this.salesMembers(project)),
      ...(project.designerId ? [project.designerId] : []),
    ];
    return this.send(to, null, {
      type: 'OPS_OVERDUE',
      title: `${OPS_STAGE_LABEL[stage.key]} is late`,
      body: `${project.name}: forecast was ${stage.forecastOn ?? '?'} and it is not done yet.`,
      ref: ref(project.id),
      dedupeKey: `ops-overdue:${project.id}:${stage.key}:${today}`,
    });
  }

  async requirementRaised(
    project: ProjectBasics,
    record: OpsRecord,
    text: string,
    byId: string,
  ): Promise<void> {
    // Members already include the installation team (they joined when payment cleared).
    void record;
    const to = [...(await this.directory.activeAdminIds()), ...project.memberIds];
    await this.send(to, byId, {
      type: 'OPS_REQUIREMENT',
      title: 'Additional requirement',
      body: `${project.name}: ${text.length > 80 ? `${text.slice(0, 79)}…` : text || 'see photos / voice note'}`,
      ref: ref(project.id),
    });
  }

  /**
   * Who works this stage on this project: its team lead, else everyone of that department on the
   * team, else (nobody assigned yet) the department's heads, who staff it. Dispatch and
   * Installation hear nothing about a job before payment: even "dispatch date moved" would tell
   * them it is waiting on money.
   */
  private async stagePeople(
    project: ProjectBasics,
    record: OpsRecord,
    stage: OpsStage,
  ): Promise<string[]> {
    const role = OPS_STAGE_ROLE[stage.key];
    if (AFTER_CLEARANCE_ROLES.includes(role) && stageOf(record, 'PAYMENT').status !== 'DONE')
      return [];
    const team = (await this.directory.find(project.memberIds)).filter(
      (u) => u.active && u.role === role,
    );
    const lead = team.find((u) => project.leadIds.includes(u.id));
    if (lead) return [lead.id];
    if (team.length > 0) return team.map((u) => u.id);
    return this.directory.activeHeadIds(role);
  }

  private async salesMembers(project: ProjectBasics): Promise<string[]> {
    const users = await this.directory.find(project.memberIds);
    return users.filter((u) => u.active && u.role === 'SALES').map((u) => u.id);
  }

  /** De-duplicated, never to the person who caused it. Returns how many were sent to. */
  private async send(userIds: string[], exceptId: string | null, alert: Alert): Promise<number> {
    const to = [...new Set(userIds)].filter((id) => id !== exceptId);
    if (to.length > 0) await this.sender.send(to, alert);
    return to.length;
  }
}

function nextStage(record: OpsRecord, key: OpsStageKey): OpsStage | null {
  const idx = OPS_STAGES.indexOf(key);
  const nextKey = OPS_STAGES[idx + 1];
  return nextKey ? stageOf(record, nextKey) : null;
}
