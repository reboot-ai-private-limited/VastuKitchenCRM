import { CLOSED_LEAD_STATUSES, type RoleName } from '@vastu/contracts';
import type { ClientSession } from 'mongoose';
import { canOwnLead } from '../application/services/leadAccess.js';
import { LeadModel, type LeadDoc } from './lead.schema.js';
import { LeadActivityModel } from './leadActivity.schema.js';

type Assignment = Pick<LeadDoc, 'assignedToId' | 'members' | 'estimatorIds' | 'estimatorLeadId'>;

// Team invitations belong to the previous role, including generic "Other" invitations.
// Do not carry them into a new department or restore them on a later transfer back.
export function afterTransfer(lead: Assignment, id: string, next: RoleName) {
  const members = lead.members.filter((m) => String(m.userId) !== id);
  const estimatorIds = lead.estimatorIds.filter((userId) => String(userId) !== id);
  const estimatorLeadId = String(lead.estimatorLeadId) === id
    ? estimatorIds[0] ?? null : lead.estimatorLeadId;
  const assignedToId = String(lead.assignedToId) === id && !canOwnLead(next)
    ? null : lead.assignedToId;
  if (members.length === lead.members.length && estimatorIds.length === lead.estimatorIds.length &&
      estimatorLeadId === lead.estimatorLeadId && assignedToId === lead.assignedToId) return null;
  return { members, estimatorIds, estimatorLeadId, assignedToId };
}

export async function removeOldLeadAssignments(
  session: ClientSession,
  employee: { id: string; name: string; role: RoleName },
  byId: string,
) {
  const { id, name, role } = employee;
  const leads = await LeadModel.find({ $or: [
    { 'members.userId': id }, { estimatorIds: id }, { estimatorLeadId: id }, { assignedToId: id },
  ] }).select('name status assignedToId members estimatorIds estimatorLeadId').session(session).lean();
  const alerts = [];
  const updates = [];
  const history = [];
  const at = new Date();
  for (const lead of leads) {
    const patch = afterTransfer(lead, id, role);
    if (!patch) continue;
    updates.push({ updateOne: { filter: { _id: lead._id }, update: { $set: patch } } });
    history.push({
      leadId: lead._id, type: 'TEAM_CHANGED', byUserId: byId, at,
      data: { removed: name, reason: 'Role changed' },
    });
    if (patch.assignedToId && String(patch.assignedToId) !== id && !CLOSED_LEAD_STATUSES.includes(lead.status)) {
      alerts.push({ ownerId: String(patch.assignedToId), leadId: String(lead._id),
        leadName: lead.name, employeeName: name, at });
    }
  }
  if (updates.length) {
    await LeadModel.bulkWrite(updates, { session });
    await LeadActivityModel.insertMany(history, { session });
  }
  return alerts;
}
