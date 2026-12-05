import type { ImageDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { FileUrls, StoragePort } from './storage.port.js';

/** Used when S3 is not configured: everything else works, only uploads say why they cannot. */
export class UnconfiguredStorage implements StoragePort {
  constructor(readonly rootFolder: string) {}

  signImageUpload(): never {
    throw AppError.unavailable(
      'Photo uploads are not set up yet. Ask an admin to configure storage.',
    );
  }

  imageUrls(publicId: string): Pick<ImageDto, 'url' | 'thumbUrl'> {
    return { url: publicId, thumbUrl: publicId };
  }

  videoUrls(publicId: string): Pick<ImageDto, 'url' | 'thumbUrl'> {
    return { url: publicId, thumbUrl: publicId };
  }

  signFileUpload(): never {
    throw AppError.unavailable(
      'File uploads are not set up yet. Ask an admin to configure storage.',
    );
  }

  fileUrls(publicId: string): FileUrls {
    return { url: publicId, thumbUrl: null, downloadUrl: publicId };
  }

  async deleteAsset(): Promise<void> {
    /* nothing was ever uploaded */
  }
}
