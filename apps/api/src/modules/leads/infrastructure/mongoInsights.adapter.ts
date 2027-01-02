import { CLOSED_LEAD_STATUSES, LEAD_STATUSES, type LeadStatus } from '@vastu/contracts';
import type { LeadInsightsPort, UserLeadActivity, UserLeadWork } from '../domain/insights.port.js';
import { LeadActivityModel } from './leadActivity.schema.js';
import { LeadDesignModel } from './leadDesign.schema.js';
import { LeadVisitModel } from './leadVisit.schema.js';
import { LeadModel } from './lead.schema.js';

export class MongoLeadInsights implements LeadInsightsPort {
  async countsByStatus() {
    const rows = await LeadModel.aggregate<{ _id: LeadStatus; n: number }>([
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]);
    const out = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
    for (const r of rows) if (r._id in out) out[r._id] = r.n;
    return out;
  }

  createdBetween(from: Date, to: Date) {
    return LeadModel.countDocuments({ createdAt: { $gte: from, $lt: to } });
  }

  async activityByUser(from: Date, to: Date): Promise<UserLeadActivity[]> {
    const rows = await LeadActivityModel.aggregate<{
      _id: unknown;
      actions: number;
      leads: unknown[];
      firstAt: Date;
      lastAt: Date;
    }>([
      { $match: { at: { $gte: from, $lt: to }, byUserId: { $ne: null } } },
      {
        $group: {
          _id: '$byUserId',
          actions: { $sum: 1 },
          leads: { $addToSet: '$leadId' },
          firstAt: { $min: '$at' },
          lastAt: { $max: '$at' },
        },
      },
    ]);
    return rows.map((r) => ({
      userId: String(r._id),
      actions: r.actions,
      leadsHandled: r.leads.length,
      firstAt: r.firstAt,
      lastAt: r.lastAt,
    }));
  }

  async recentStaffActions(userId: string, from: Date, to: Date) {
    const actions = await LeadActivityModel.find({ byUserId: userId, at: { $gte: from, $lt: to } })
      .select('leadId type at').sort({ at: -1, _id: -1 }).limit(12).lean();
    const leads = await LeadModel.find({ _id: { $in: actions.map((a) => a.leadId) } })
      .select('name').lean();
    const names = new Map(leads.map((l) => [String(l._id), l.name]));
    return actions.map(({ leadId, type, at }) => ({
      leadName: names.get(String(leadId)) ?? 'Unknown lead', type, at,
    }));
  }

  async workByUser(from: Date, to: Date): Promise<UserLeadWork[]> {
    type Row = { _id: { userId: unknown; kind?: string | null }; n: number };
    const at = { $gte: from, $lt: to };
    const [sent, visits, uploads] = await Promise.all([
      LeadActivityModel.aggregate<Row>([
        { $match: { type: 'PROPOSAL_SENT', at, byUserId: { $ne: null } } },
        { $group: { _id: { userId: '$byUserId', kind: '$data.kind' }, n: { $sum: 1 } } },
      ]),
      LeadVisitModel.aggregate<Row>([
        { $match: { at } },
        { $group: { _id: { userId: '$userId' }, n: { $sum: 1 } } },
      ]),
      LeadDesignModel.aggregate<Row>([
        { $match: { at, deletedAt: null } },
        { $group: { _id: { userId: '$userId', kind: '$kind' }, n: { $sum: 1 } } },
      ]),
    ]);
    const by = new Map<string, UserLeadWork>();
    const row = (id: unknown) => {
      const userId = String(id);
      const found = by.get(userId) ?? {
        userId,
        brochuresSent: 0,
        proposalsSent: 0,
        visits: 0,
        designs: 0,
        estimates: 0,
      };
      by.set(userId, found);
      return found;
    };
    // An entry from before brochures existed has no kind: it was a proposal.
    for (const r of sent)
      row(r._id.userId)[r._id.kind === 'BROCHURE' ? 'brochuresSent' : 'proposalsSent'] += r.n;
    for (const r of visits) row(r._id.userId).visits += r.n;
    for (const r of uploads) {
      // Uploads from before kinds existed are designs.
      if (r._id.kind === 'ESTIMATE') row(r._id.userId).estimates += r.n;
      else if (r._id.kind !== 'MEASUREMENT') row(r._id.userId).designs += r.n;
    }
    return [...by.values()];
  }

  async openLeadIds(limit: number) {
    const docs = await LeadModel.find({ status: { $nin: CLOSED_LEAD_STATUSES } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('_id');
    return docs.map((d) => d.id as string);
  }

  async wonLeadIds(from: Date, to: Date, limit: number) {
    const docs = await LeadModel.find({ status: 'WON', statusChangedAt: { $gte: from, $lt: to } })
      .limit(limit)
      .select('_id');
    return docs.map((d) => d.id as string);
  }

  async wonLeads(from: Date, to: Date, limit: number) {
    const docs = await LeadModel.find({ status: 'WON', statusChangedAt: { $gte: from, $lt: to } })
      .limit(limit)
      .select('_id assignedToId');
    return docs.map((d) => ({
      leadId: d.id as string,
      assignedToId: d.assignedToId ? d.assignedToId.toString() : null,
    }));
  }
}
