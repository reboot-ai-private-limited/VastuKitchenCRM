import { AFTER_CLEARANCE_ROLES, OPS_STAGE_ROLE, type OpsStageKey } from '@vastu/contracts';
import { can, hidesMoney } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { OpsRecord } from '../../domain/ops.entity.js';
import { stageOf } from '../../domain/ops.rules.js';
import type { ActorRef, ProjectBasics } from '../../domain/ports.js';

/**
 * Who sees and does what in operations. Access comes from the PROJECT TEAM: the people of a
 * department put on the project work that department's stage. Decided here, from the data and the
 * department table in contracts, so use cases never branch on role names themselves.
 */

/**
 * May see money: amounts, payment mode, even whether a customer has paid. The "Money" row of the
 * roles & permissions matrix (Admin, Accounts and Sales by default).
 */
export const canSeePayment = (actor: ActorRef): boolean => !hidesMoney(actor.role);

const isAdmin = (actor: ActorRef) => actor.role === 'ADMIN';
const paid = (record: OpsRecord) => stageOf(record, 'PAYMENT').status === 'DONE';

/** On the project team. Dispatch/Installation people only join once payment is cleared. */
export const isMember = (actor: ActorRef, project: ProjectBasics): boolean =>
  project.memberIds.includes(actor.id) || project.designerId === actor.id;

/**
 * Admin, a team member, or a team leader / department head (they oversee every job). A Dispatch or
 * Installation head still sees nothing before the payment is cleared.
 */
export function canSeeJob(actor: ActorRef, record: OpsRecord, project: ProjectBasics): boolean {
  if (isAdmin(actor) || isMember(actor, project)) return true;
  if (!actor.isLead) return false;
  return !AFTER_CLEARANCE_ROLES.includes(actor.role) || paid(record);
}

/**
 * May `actor` tick, plan or complete this stage? The Admin; anyone on the project from that stage's
 * department; that department's head. Handover is also the salesperson's and designer's.
 */
export function canActOn(
  actor: ActorRef,
  record: OpsRecord,
  project: ProjectBasics,
  key: OpsStageKey,
): boolean {
  if (isAdmin(actor)) return true;
  if (key === 'PAYMENT' && !can(actor.role, 'payments', 'EDIT')) return false;
  if (!canSeeJob(actor, record, project)) return false;
  const dept = OPS_STAGE_ROLE[key];
  if (actor.role === dept) return isMember(actor, project) || actor.isLead === true;
  return key === 'HANDOVER' && actor.role === 'DESIGNER' && isMember(actor, project);
}

/** "Send to production": the Admin, the Design head or the project's own designer. */
export function canStart(actor: ActorRef, project: ProjectBasics): boolean {
  return (
    isAdmin(actor) ||
    (actor.role === 'DESIGNER' && (actor.isLead === true || project.designerId === actor.id))
  );
}

/** Throws NOT FOUND (not FORBIDDEN): a job you may not see does not exist for you. */
export function assertCanSee(actor: ActorRef, record: OpsRecord, project: ProjectBasics): void {
  if (!canSeeJob(actor, record, project)) throw AppError.notFound('Project not found.');
}

/** Remove a file from a stage's list: who uploaded it, that stage's team, or the Admin. */
export function canRemoveFile(
  actor: ActorRef,
  record: OpsRecord,
  project: ProjectBasics,
  key: OpsStageKey,
  uploadedById: string | null,
): boolean {
  if (stageOf(record, key).status === 'DONE' && !isAdmin(actor)) return false;
  return isAdmin(actor) || uploadedById === actor.id || canActOn(actor, record, project, key);
}

/** Remove a photo / video / voice note from a requirement: its uploader, who raised it, the site team, Admin. */
export function canRemoveRequirementMedia(
  actor: ActorRef,
  record: OpsRecord,
  project: ProjectBasics,
  raisedById: string,
  uploadedById: string | null,
): boolean {
  return (
    isAdmin(actor) ||
    uploadedById === actor.id ||
    raisedById === actor.id ||
    canActOn(actor, record, project, 'INSTALLATION')
  );
}
