import type { Request, Router } from 'express';
import type { ListAuditQueryDto, RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { AuditPublicContract } from './audit.public.js';
import { MongoAuditLog } from './infrastructure/mongoAudit.adapter.js';
import { buildAuditRouter } from './interface/audit.route.js';

export interface AuditContainer {
  contract: AuditPublicContract;
  /** Mounted at `/api/audit`. */
  buildRouter: () => Router;
}

export interface AuditDeps {
  identity: IdentityPublicContract;
  isSuperAdmin: (actor: { role: RoleName; isLead: boolean }) => Promise<boolean>;
}

export function buildAuditContainer(deps: AuditDeps): AuditContainer {
  const log = new MongoAuditLog();
  const nameOf = async (id: string): Promise<string> =>
    (await deps.identity.getUserSummaries([id]).catch(() => []))[0]?.name ?? 'Unknown';

  return {
    contract: {
      record: async (input) => {
        const actor = input.actor ? { ...input.actor, name: await nameOf(input.actor.id) } : null;
        await log.write({ ...input, actor });
      },
    },
    buildRouter: () =>
      buildAuditRouter(
        asyncHandler(async (req: Request, res) => {
          if (!req.user || !(await deps.isSuperAdmin(req.user))) {
            throw AppError.forbidden('Only a Super admin can see the audit log.');
          }
          const q = req.query as unknown as ListAuditQueryDto;
          const { items, total } = await log.list(q);
          sendSuccess(req, res, {
            items,
            page: q.page,
            pageSize: q.pageSize,
            total,
            totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
          });
        }),
      ),
  };
}
