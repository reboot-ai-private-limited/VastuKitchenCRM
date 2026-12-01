import { Readable, Transform } from 'node:stream';
import { Router } from 'express';
import type { RoleName } from '@vastu/contracts';
import { env } from '@/config/env.js';
import { AppError } from '@/shared/errors/AppError.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { createStorage } from './createStorage.js';

const MAX_RELAY_MB = Math.max(
  env.UPLOAD_MAX_RELAY_MB,
  env.UPLOAD_MAX_VIDEO_MB,
  env.UPLOAD_MAX_IMAGE_MB,
);
const MAX_RELAY_BYTES = MAX_RELAY_MB * 1024 * 1024;
const RELAY_TIMEOUT_MS = 120_000;

type FetchOptions = Parameters<typeof fetch>[1] & { duplex?: 'half' };

export interface UploadRelayDeps {
  isInUse: (publicId: string) => Promise<boolean>;
  canDelete: (
    actor: { id: string; role: RoleName; isLead: boolean },
    publicId: string,
  ) => Promise<boolean>;
}

/**
 * Server-side upload relay. The browser posts the signed multipart form here (same fields the
 * signed ticket hands out) and we stream it on to Cloudinary untouched: no parsing, no buffering.
 * The browser therefore never talks to Cloudinary directly. The signature still decides what is
 * allowed (folder, formats); we only check the target is OUR Cloudinary upload endpoint.
 */
export function buildUploadRelayRouter(deps: UploadRelayDeps): Router {
  const router = Router();

  router.post('/relay', authenticate, async (req, res, next) => {
    try {
      const cloud = env.CLOUDINARY_CLOUD_NAME;
      if (!cloud) throw AppError.unavailable('Uploads are not set up yet. Ask an admin.');

      const target = typeof req.query.target === 'string' ? req.query.target : '';
      const allowed = [
        `https://api.cloudinary.com/v1_1/${cloud}/image/upload`,
        `https://api.cloudinary.com/v1_1/${cloud}/auto/upload`,
      ];
      if (!allowed.includes(target)) throw AppError.badRequest('Unknown upload target.');

      const contentType = req.headers['content-type'] ?? '';
      if (!contentType.startsWith('multipart/form-data')) {
        throw AppError.badRequest('Send the upload as multipart form data.');
      }
      const rawLength = req.headers['content-length'];
      const length = rawLength !== undefined ? Number(rawLength) : undefined;
      if (length !== undefined && (!Number.isFinite(length) || length < 0)) {
        throw AppError.badRequest('Invalid upload size.');
      }
      if (length !== undefined && length > MAX_RELAY_BYTES) {
        throw AppError.badRequest(`That file is too large (${MAX_RELAY_MB} MB max).`);
      }

      let seenBytes = 0;
      const limiter = new Transform({
        transform(chunk: Buffer, _encoding, cb) {
          seenBytes += chunk.length;
          if (seenBytes > MAX_RELAY_BYTES) {
            cb(AppError.badRequest(`That file is too large (${MAX_RELAY_MB} MB max).`));
            return;
          }
          cb(null, chunk);
        },
      });
      const bodyStream = req.pipe(limiter);

      const headers: Record<string, string> = { 'content-type': contentType };
      if (length !== undefined && length > 0) headers['content-length'] = String(length);

      const upstream = await fetch(target, {
        method: 'POST',
        headers,
        body: Readable.toWeb(bodyStream) as unknown as ReadableStream,
        // Node needs this to stream a request body.
        duplex: 'half',
        signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      } as FetchOptions);

      res
        .status(upstream.status)
        .type(upstream.headers.get('content-type') ?? 'application/json')
        .send(await upstream.text());
    } catch (err) {
      next(err);
    }
  });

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
        `^${escapeRegExp(storage.rootFolder)}/(projects/[a-f0-9]{24}/(files/|ops/)?|leads/[a-f0-9]{24}/(visits|design)/|proposals/[a-f0-9]{24}/)[^/]+$`,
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
