import type { RoleName } from '@vastu/contracts';
import { logger } from '@/shared/logging/logger.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { NotificationsPublicContract } from '@/modules/notifications/notifications.public.js';
import type { OperationsPublicContract } from '@/modules/operations/operations.public.js';
import type { ProjectsPublicContract } from '@/modules/projects/projects.public.js';
import type {
  ActorRef,
  Alert,
  AlertSenderPort,
  DirectoryUser,
  Membership,
  ProductionPort,
  ProjectsGatewayPort,
  UserDirectoryPort,
} from '../domain/ports.js';

/** To-dos' only doors into the other modules: their public contracts. */

export class ProjectsGateway implements ProjectsGatewayPort {
  constructor(private readonly projects: ProjectsPublicContract) {}

  membership(actor: ActorRef, projectId: string): Promise<Membership> {
    return this.projects.getMembership(actor, projectId);
  }

  recordActivity(
    projectId: string,
    activity: Parameters<ProjectsGatewayPort['recordActivity']>[1],
  ): Promise<void> {
    return this.projects.recordActivity(projectId, activity);
  }

  history(projectId: string, todoId: string) {
    return this.projects.todoActivity(projectId, todoId);
  }

  async approveDesign(actor: ActorRef, projectId: string): Promise<void> {
    const who = { id: actor.id, role: actor.role, ...(actor.isLead ? { isLead: true } : {}) };
    await this.projects.changeDesignStage(who, projectId, 'APPROVED');
  }

  setDesignNotNeeded(projectId: string, notNeeded: boolean) {
    return this.projects.setDesignNotNeeded(projectId, notNeeded);
  }

  setDesignProgress(projectId: string, stage: 'NOT_STARTED' | 'IN_DESIGN' | 'SHARED') {
    return this.projects.setDesignProgress(projectId, stage);
  }

  close(actor: ActorRef, projectId: string) {
    return this.projects.closeProject(actor, projectId);
  }

  joinSalesOwner(projectId: string) {
    return this.projects.joinSalesOwner(projectId);
  }

  addToTeam(projectId: string, userId: string, byId: string | null) {
    return this.projects.addToDepartmentTeam(projectId, userId, byId);
  }

  basics(projectId: string) {
    return this.projects.getProjectBasics(projectId);
  }

  accessible(actor: ActorRef, projectIds: string[]) {
    return this.projects.filterAccessible(actor, projectIds);
  }

  names(projectIds: string[]) {
    return this.projects.getProjectNames(projectIds);
  }
}

export class OperationsProduction implements ProductionPort {
  constructor(private readonly operations: OperationsPublicContract) {}

  state(projectId: string) {
    return this.operations.todoState(projectId);
  }

  snapshot(projectId: string) {
    return this.operations.todoSnapshot(projectId);
  }

  setCharge(
    projectId: string,
    todoId: string,
    label: string,
    amount: number | null,
    about?: { description?: string | null; byId?: string | null },
  ) {
    return this.operations.setCharge(projectId, todoId, label, amount, about);
  }

  takeOver(projectId: string) {
    return this.operations.takeOverByTodos(projectId);
  }

  mirror(projectId: string, byId: string, todos: Parameters<ProductionPort['mirror']>[2]) {
    return this.operations.mirrorTodos(projectId, byId, todos);
  }
}

export class IdentityUserDirectory implements UserDirectoryPort {
  constructor(private readonly identity: IdentityPublicContract) {}

  async find(ids: string[]): Promise<DirectoryUser[]> {
    if (ids.length === 0) return [];
    return this.identity.getUserSummaries(ids);
  }

  adminIds(): Promise<string[]> {
    return this.identity.getActiveAdminIds();
  }

  async withRole(role: RoleName): Promise<DirectoryUser[]> {
    return (await this.identity.getStaff())
      .filter((u) => u.active && u.role === role)
      .map(({ id, name, isLead, active }) => ({ id, name, role, isLead, active }));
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
        logger.error({ err: String(r.reason), type: alert.type }, 'to-do alert not delivered');
    }
  }
}
