import { OPS_STAGE_ROLE, type OpsStageKey, type RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { OpsRecord } from '../../domain/ops.entity.js';
import { stageOf } from '../../domain/ops.rules.js';
import type { ActorRef, ProjectBasics } from '../../domain/ports.js';

/**
 * Who sees and does what in operations. Decided here, from the data and the department table in
 * contracts, so use cases never branch on role names themselves.
 */

/** Roles that may see money: amounts, payment mode, even whether a customer has paid. */
const PAYMENT_VISIBLE_TO: readonly RoleName[] = ['ADMIN', 'ACCOUNTS', 'SALES'];

/** Departments that work every job in production (they are not project members). */
const SEES_EVERY_JOB: readonly RoleName[] = ['PRODUCTION', 'OFFICE', 'FACTORY', 'ACCOUNTS'];

/**
 * Departments that only learn of a job once it may leave the factory. They must never see payment
 * status, so they simply do not see the job until it has been cleared.
 */
const AFTER_CLEARANCE: readonly RoleName[] = ['DISPATCH', 'INSTALLATION'];

export const canSeePayment = (actor: ActorRef): boolean => PAYMENT_VISIBLE_TO.includes(actor.role);

const isAdmin = (actor: ActorRef) => actor.role === 'ADMIN';
const isMember = (actor: ActorRef, project: ProjectBasics) =>
  project.memberIds.includes(actor.id) || project.designerId === actor.id;

export function canSeeJob(actor: ActorRef, record: OpsRecord, project: ProjectBasics): boolean {
  if (isAdmin(actor) || actor.isLead) return seesAfterClearance(actor, record);
  if (isMember(actor, project)) return true;
  if (SEES_EVERY_JOB.includes(actor.role)) return true;
  if (AFTER_CLEARANCE.includes(actor.role)) return stageOf(record, 'PAYMENT').status === 'DONE';
  // An owner someone picked by hand always sees their own job.
  return record.stages.some((s) => s.ownerId === actor.id);
}

/** A Dispatch or Installation lead still only sees cleared jobs. */
function seesAfterClearance(actor: ActorRef, record: OpsRecord): boolean {
  if (AFTER_CLEARANCE.includes(actor.role)) return stageOf(record, 'PAYMENT').status === 'DONE';
  return true;
}

/** The board of every job: Admin and team leads. Everyone else works from "my queue". */
export const canSeeBoard = (actor: ActorRef): boolean => isAdmin(actor) || actor.isLead === true;

/** May `actor` tick, forecast or complete this stage? */
export function canActOn(
  actor: ActorRef,
  record: OpsRecord,
  project: ProjectBasics,
  key: OpsStageKey,
): boolean {
  if (isAdmin(actor)) return true;
  if (key === 'PAYMENT' && !canSeePayment(actor)) return false;
  const stage = stageOf(record, key);
  if (stage.ownerId === actor.id) return true;
  if (actor.role === OPS_STAGE_ROLE[key]) return true;
  // Handover is the project team's to do (the salesperson or designer who sold and designed it).
  return key === 'HANDOVER' && isMember(actor, project);
}

/** "Send to production": the Admin, the Design head or the project's own designer. */
export function canStart(actor: ActorRef, project: ProjectBasics): boolean {
  return (
    isAdmin(actor) ||
    (actor.role === 'DESIGNER' && (actor.isLead === true || project.designerId === actor.id))
  );
}

/** Assign a stage: the Admin or that department's lead; a department member may take it themselves. */
export function canSetOwner(actor: ActorRef, key: OpsStageKey, ownerId: string | null): boolean {
  if (isAdmin(actor)) return true;
  if (actor.role !== OPS_STAGE_ROLE[key]) return false;
  return actor.isLead === true || ownerId === actor.id;
}

/** Throws NOT FOUND (not FORBIDDEN): a job you may not see does not exist for you. */
export function assertCanSee(actor: ActorRef, record: OpsRecord, project: ProjectBasics): void {
  if (!canSeeJob(actor, record, project)) throw AppError.notFound('Project not found.');
}
