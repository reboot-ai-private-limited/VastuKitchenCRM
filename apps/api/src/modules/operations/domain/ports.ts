import type {
  DesignStage,
  NotificationRefDto,
  NotificationType,
  OpsStageKey,
  ProjectActivityType,
  ProjectStage,
  ProjectStep,
  RoleName,
} from '@vastu/contracts';
import type { NewOpsRecord, OpsRecord } from './ops.entity.js';

export interface ActorRef {
  id: string;
  role: RoleName;
  isLead?: boolean | undefined;
}

export interface OpsRepositoryPort {
  findByProject(projectId: string): Promise<OpsRecord | null>;
  /** Fails with CONFLICT when the project already has one. */
  create(record: NewOpsRecord): Promise<OpsRecord>;
  /** Writes the whole record back (stages and requirements are small, embedded arrays). */
  save(record: OpsRecord): Promise<void>;
  /** Every record, newest first. Few hundred at most: a kitchen firm runs dozens of jobs at once. */
  listAll(): Promise<OpsRecord[]>;
  /** Records with a stage that is not done and whose forecast is before `today`. */
  findWithLateStages(today: string, limit: number): Promise<OpsRecord[]>;
}

export interface ProjectBasics {
  id: string;
  name: string;
  memberIds: string[];
  customerId: string;
  stage: ProjectStage;
  designStage: DesignStage;
  designerId: string | null;
  siteAddress: string | null;
  /** One team lead per department on this project. */
  leadIds: string[];
  /** Order value (₹). */
  value: number | null;
}

export interface ProjectsGatewayPort {
  basics(projectId: string): Promise<ProjectBasics | null>;
  manyBasics(projectIds: string[]): Promise<ProjectBasics[]>;
  setStage(projectId: string, stage: 'PRODUCTION' | 'SITE'): Promise<void>;
  /** The project's status: its current production step and whether that step is late. */
  setStep(projectId: string, step: ProjectStep, late: boolean): Promise<void>;
  setValue(projectId: string, value: number): Promise<void>;
  /** Lets the waiting Dispatch / Installation people into the project. */
  markPaymentCleared(projectId: string): Promise<void>;
  close(actor: ActorRef, projectId: string): Promise<void>;
  recordActivity(
    projectId: string,
    activity: { type: ProjectActivityType; actorId: string | null; data: Record<string, unknown> },
  ): Promise<void>;
}

export interface DirectoryUser {
  id: string;
  name: string;
  role: RoleName;
  active: boolean;
  isLead: boolean;
}

export interface UserDirectoryPort {
  find(ids: string[]): Promise<DirectoryUser[]>;
  /** Active staff with this role: the department to alert when a stage has no owner. */
  activeIdsByRole(role: RoleName): Promise<string[]>;
  activeAdminIds(): Promise<string[]>;
  /** Active team leaders / heads of a department. */
  activeHeadIds(role: RoleName): Promise<string[]>;
}

export interface Alert {
  type: NotificationType;
  title: string;
  body: string;
  ref: NotificationRefDto;
  dedupeKey?: string;
}

export interface AlertSenderPort {
  send(userIds: string[], alert: Alert): Promise<void>;
}

export type { OpsStageKey };
