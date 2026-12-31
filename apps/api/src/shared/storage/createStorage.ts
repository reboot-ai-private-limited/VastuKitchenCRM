import { env } from '@/config/env.js';
import { logger } from '@/shared/logging/logger.js';
import { S3Storage } from './s3Storage.adapter.js';
import type { StoragePort } from './storage.port.js';
import { UnconfiguredStorage } from './unconfiguredStorage.js';

const MB = 1024 * 1024;

/** S3 when the bucket and both keys are set, otherwise a stand-in that explains itself. */
export function createStorage(): StoragePort {
  const { S3_BUCKET, S3_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, STORAGE_ROOT_FOLDER } =
    env;
  if (S3_BUCKET && S3_REGION && AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY) {
    return new S3Storage({
      bucket: S3_BUCKET,
      region: S3_REGION,
      accessKeyId: AWS_ACCESS_KEY_ID,
      secretAccessKey: AWS_SECRET_ACCESS_KEY,
      rootFolder: STORAGE_ROOT_FOLDER,
      webBase: env.WEB_BASE_URL,
      maxImageBytes: env.UPLOAD_MAX_IMAGE_MB * MB,
      maxFileBytes: Math.max(env.UPLOAD_MAX_VIDEO_MB, env.UPLOAD_MAX_RELAY_MB) * MB,
    });
  }
  logger.warn('S3 is not configured: photo uploads are disabled');
  return new UnconfiguredStorage(STORAGE_ROOT_FOLDER, env.WEB_BASE_URL);
}
