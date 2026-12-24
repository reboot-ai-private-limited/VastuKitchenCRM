import { DAMAGE_ACTIONS, RECOUNT_ACTIONS, RETURN_ACTIONS, type AuditEntryDto, type ListAuditQueryDto } from '@vastu/contracts';
import { getRequestId } from '@/shared/http/request-context.js';
import { logger } from '@/shared/logging/logger.js';
import type { AuditRecordInput } from '../audit.public.js';
import { AuditModel, type AuditDoc } from './audit.schema.js';

/** Plain JSON copy, so a Mongoose document or a Date in `before`/`after` can be stored safely. */
const plain = (v: unknown): unknown => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

export class MongoAuditLog {
  async write(input: Omit<AuditRecordInput, 'actor'> & { actor: { id: string; name: string; role: string } | null }): Promise<void> {
    try {
      await AuditModel.create({
        at: new Date(),
        actor: input.actor,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        entityLabel: input.entityLabel ?? null,
        before: plain(input.before),
        after: plain(input.after),
        requestId: getRequestId() ?? null,
      });
    } catch (err) {
      logger.error({ err, action: input.action }, 'audit write failed');
    }
  }

  async list(q: ListAuditQueryDto): Promise<{ items: AuditEntryDto[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (q.actorId) filter['actor.id'] = q.actorId;
    if (q.entity) filter['entity'] = q.entity;
    if (q.entityId) filter['entityId'] = q.entityId;
    if (q.action) filter['action'] = q.action;
    if (q.from || q.to) {
      // Business days are IST, so a date means 00:00 to 24:00 there.
      const at: Record<string, Date> = {};
      if (q.from) at['$gte'] = new Date(`${q.from}T00:00:00+05:30`);
      if (q.to) at['$lt'] = new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86_400_000);
      filter['at'] = at;
    }
    if (q.search) {
      const rx = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter['$or'] = [{ entityLabel: rx }, { action: rx }, { 'actor.name': rx }];
    }
    if (q.priority) {
      filter['$and'] = [
        {
          $or: [
            { action: { $in: [...RECOUNT_ACTIONS, ...DAMAGE_ACTIONS] } },
            { action: { $in: RETURN_ACTIONS }, 'after.lines.damaged': { $gt: 0 } },
          ],
        },
      ];
    }
    const [docs, total] = await Promise.all([
      AuditModel.find(filter)
        .sort({ at: q.sortOrder === 'asc' ? 1 : -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean(),
      AuditModel.countDocuments(filter),
    ]);
    return {
      items: docs.map((d: AuditDoc & { _id: unknown }) => ({
        id: String(d._id),
        at: d.at.toISOString(),
        actor: d.actor,
        action: d.action,
        entity: d.entity,
        entityId: d.entityId,
        entityLabel: d.entityLabel,
        before: d.before ?? null,
        after: d.after ?? null,
        requestId: d.requestId,
      })),
      total,
    };
  }
}
