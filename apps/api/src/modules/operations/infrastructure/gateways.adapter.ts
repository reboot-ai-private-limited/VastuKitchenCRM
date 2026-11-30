import type { ProjectStep, RoleName } from '@vastu/contracts';
import { logger } from '@/shared/logging/logger.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type {
  ActorRef,
  Alert,
  AlertSenderPort,
  DirectoryUser,
  ProjectBasics,
  ProjectsGatewayPort,
  UserDirectoryPort,
} from '../domain/ports.js';

/** Operations' only doors into other modules: their public contracts. */

export class ProjectsGateway implements ProjectsGatewayPort {
  constructor(private readonly projects: ProjectsPublicContract) {}

  basics(projectId: string): Promise<ProjectBasics | null> {
    return this.projects.getProjectBasics(projectId);
  }

  async manyBasics(projectIds: string[]): Promise<ProjectBasics[]> {
    const found = await Promise.all(projectIds.map((id) => this.projects.getProjectBasics(id)));
    return found.filter((p) => p !== null);
  }

  setStage(projectId: string, stage: 'PRODUCTION' | 'SITE'): Promise<void> {
    return this.projects.setStageFromOps(projectId, stage);
  }

  setStep(projectId: string, step: ProjectStep, late: boolean): Promise<void> {
    return this.projects.setStep(projectId, step, late);
  }

  setValue(projectId: string, value: number): Promise<void> {
    return this.projects.setValue(projectId, value);
  }

  markPaymentCleared(projectId: string): Promise<void> {
    return this.projects.markPaymentCleared(projectId);
  }

  close(actor: ActorRef, projectId: string): Promise<void> {
    return this.projects.closeProject(actor, projectId);
  }

  recordActivity(
    projectId: string,
    activity: Parameters<ProjectsGatewayPort['recordActivity']>[1],
  ): Promise<void> {
    return this.projects.recordActivity(projectId, activity);
  }
}

export class IdentityUserDirectory implements UserDirectoryPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  async find(ids: string[]): Promise<DirectoryUser[]> {
    if (ids.length === 0) return [];
    return this.identity.getUserSummaries(ids);
  }

  async activeIdsByRole(role: RoleName): Promise<string[]> {
    return (await this.identity.getStaff())
      .filter((u) => u.active && u.role === role)
      .map((u) => u.id);
  }

  activeAdminIds(): Promise<string[]> {
    return this.identity.getActiveAdminIds();
  }

  async activeHeadIds(role: RoleName): Promise<string[]> {
    return (await this.identity.getStaff())
      .filter((u) => u.active && u.isLead && u.role === role)
      .map((u) => u.id);
  }
}

export class NotificationsAlertSender implements AlertSenderPort {
  constructor(private readonly notifications: NotificationsPublicContract) {}

  async send(userIds: string[], alert: Alert): Promise<void> {
    const results = await Promise.allSettled(
      userIds.map((userId) => this.notifications.notify({ userId, ...alert })),
    );
    // A failed alert must never fail the change that caused it: log it and move on.
    for (const r of results) {
      if (r.status === 'rejected')
        logger.error({ err: String(r.reason), type: alert.type }, 'operations alert not delivered');
    }
  }
}
