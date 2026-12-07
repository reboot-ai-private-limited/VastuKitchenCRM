import { Router } from 'express';
import type { RoleName } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { createStorage } from './createStorage.js';

export interface UploadRelayDeps {
  isInUse: (publicId: string) => Promise<boolean>;
  canDelete: (
    actor: { id: string; role: RoleName; isLead: boolean },
    publicId: string,
  ) => Promise<boolean>;
}

/**
 * Uploads go straight from the app to S3 with a presigned ticket, so there is nothing to relay.
 * What remains is cancelling an upload: removing a file that was never attached to anything.
 */
export function buildUploadRelayRouter(deps: UploadRelayDeps): Router {
  const router = Router();

  /**
   * Cancelling an upload removes the file. Only files inside a known entity folder, only by an
   * actor who can access that entity, and only while no record uses them.
   */
  router.delete('/', authenticate, async (req, res, next) => {
    try {
      if (!req.user) throw AppError.unauthenticated();
      const storage = createStorage();
      const publicId = typeof req.query.publicId === 'string' ? req.query.publicId : '';
      const shape = new RegExp(
        `^${escapeRegExp(storage.rootFolder)}/(projects/[a-f0-9]{24}/(files/|ops/|todos/)?|leads/[a-f0-9]{24}/(visits|design|measurement|estimate)/|proposals/[a-f0-9]{24}/)[^/]+$`,
      );
      if (!shape.test(publicId) || publicId.includes('..')) {
        throw AppError.badRequest('Unknown file.');
      }
      const allowed = await deps.canDelete(
        { id: req.user.sub, role: req.user.role, isLead: req.user.isLead },
        publicId,
      );
      if (!allowed) throw AppError.notFound('Unknown file.');
      if (await deps.isInUse(publicId)) throw AppError.conflict('That file is already in use.');
      await storage.deleteAsset(publicId);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
