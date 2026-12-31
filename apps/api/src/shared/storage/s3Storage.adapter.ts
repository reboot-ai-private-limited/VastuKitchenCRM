import { bundledPhoto } from './bundledPhoto.js';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { ImageDto, UploadTicketDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { FileUrls, StoragePort } from './storage.port.js';

/** A ticket stays valid for 55 minutes (S3 checks the policy's expiry when the upload starts). */
const TICKET_MINUTES = 55;
/** Display URLs live at least 6 hours; see `presignGet` for why the real lifetime is a bit longer. */
const GET_MIN_VALID_SECONDS = 6 * 3600;
const GET_WINDOW_SECONDS = 3600;

export interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  rootFolder: string;
  webBase?: string;
  /** Largest photo / any file, in bytes. S3 itself rejects anything bigger (signed into the policy). */
  maxImageBytes: number;
  maxFileBytes: number;
}

const hmac = (key: Buffer | string, data: string): Buffer =>
  createHmac('sha256', key).update(data).digest();
const sha256 = (data: string): string => createHash('sha256').update(data).digest('hex');
/** `20261111T100000Z` */
const amzDate = (d: Date): string => d.toISOString().replace(/[:-]|\.\d{3}/g, '');
/** RFC 3986 percent-encoding, as SigV4 wants it (`encodeURIComponent` leaves `!'()*` alone). */
const enc = (s: string): string =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const signingKeyFor = (secret: string, day: string, region: string): Buffer =>
  hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), 's3'), 'aws4_request');

/** A SigV4 query-string presigned `GET` for one S3 object (virtual-hosted style). */
export function sigV4PresignGet(o: {
  host: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  key: string;
  date: Date;
  expiresSeconds: number;
  disposition?: string;
}): string {
  const date = amzDate(o.date);
  const day = date.slice(0, 8);
  const scope = `${day}/${o.region}/s3/aws4_request`;
  const params: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${o.accessKeyId}/${scope}`,
    'X-Amz-Date': date,
    'X-Amz-Expires': String(o.expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };
  if (o.disposition) params['response-content-disposition'] = o.disposition;
  const query = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k] as string)}`)
    .join('&');
  const path = `/${o.key.split('/').map(enc).join('/')}`;
  const canonical = ['GET', path, query, `host:${o.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', date, scope, sha256(canonical)].join('\n');
  const signature = hmac(signingKeyFor(o.secretAccessKey, day, o.region), toSign).toString('hex');
  return `https://${o.host}${path}?${query}&X-Amz-Signature=${signature}`;
}

/**
 * Photos and files in a PRIVATE S3 bucket. Hand-rolled SigV4 (like the Cloudinary adapter was):
 * the port is synchronous, and the SDK's presigners are async. `storage.test.ts` checks the signing against AWS's published
 * test vector, and `pnpm check:storage` exercises the real bucket.
 *
 * - Uploads: a presigned POST policy. The object key is fixed by us (`<folder>/<uuid>`), the size
 *   is capped, and photos must be sent as `image/*`. The ticket also carries the key as `publicId`,
 *   because S3 answers an upload with an empty 204.
 * - Display: presigned GET URLs. There is no resizing, so the thumbnail is the original.
 */
export class S3Storage implements StoragePort {
  readonly rootFolder: string;
  private readonly host: string;
  private readonly client: S3Client;

  constructor(private readonly config: S3Config) {
    this.rootFolder = config.rootFolder;
    this.host = `${config.bucket}.s3.${config.region}.amazonaws.com`;
    this.client = new S3Client({
      region: config.region,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  private signingKey(day: string): Buffer {
    return signingKeyFor(this.config.secretAccessKey, day, this.config.region);
  }

  private ticket(
    key: string,
    maxBytes: number,
    contentTypePrefix: string,
    now: Date,
  ): UploadTicketDto {
    const expires = new Date(now.getTime() + TICKET_MINUTES * 60_000);
    const date = amzDate(now);
    const day = date.slice(0, 8);
    const credential = `${this.config.accessKeyId}/${day}/${this.config.region}/s3/aws4_request`;
    const policy = Buffer.from(
      JSON.stringify({
        expiration: expires.toISOString(),
        conditions: [
          { bucket: this.config.bucket },
          { key },
          ['content-length-range', 1, maxBytes],
          ['starts-with', '$Content-Type', contentTypePrefix],
          { 'x-amz-algorithm': 'AWS4-HMAC-SHA256' },
          { 'x-amz-credential': credential },
          { 'x-amz-date': date },
        ],
      }),
    ).toString('base64');
    return {
      url: `https://${this.host}/`,
      method: 'POST',
      fileField: 'file',
      // `Content-Type` is NOT here: the client adds it (the file's own type) before the file.
      fields: {
        key,
        'x-amz-algorithm': 'AWS4-HMAC-SHA256',
        'x-amz-credential': credential,
        'x-amz-date': date,
        policy,
        'x-amz-signature': hmac(this.signingKey(day), policy).toString('hex'),
      },
      publicId: key,
      expiresAt: expires.toISOString(),
    };
  }

  signImageUpload(folder: string, now: Date = new Date()): UploadTicketDto {
    return this.ticket(`${folder}/${randomUUID()}`, this.config.maxImageBytes, 'image/', now);
  }

  signFileUpload(folder: string, now: Date = new Date()): UploadTicketDto {
    return this.ticket(`${folder}/${randomUUID()}`, this.config.maxFileBytes, '', now);
  }

  /**
   * A presigned GET URL. The signing time is rounded down to the hour and the lifetime is 7 hours,
   * so the URL is at least 6 hours from expiry AND identical for every request within the same
   * hour — the browser and the phone can cache images instead of refetching on every API call.
   */
  presignGet(publicId: string, now: Date = new Date(), disposition?: string): string {
    const windowStart = new Date(
      Math.floor(now.getTime() / 1000 / GET_WINDOW_SECONDS) * GET_WINDOW_SECONDS * 1000,
    );
    return sigV4PresignGet({
      host: this.host,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      key: publicId,
      date: windowStart,
      expiresSeconds: GET_MIN_VALID_SECONDS + GET_WINDOW_SECONDS,
      ...(disposition ? { disposition } : {}),
    });
  }

  imageUrls(publicId: string): Pick<ImageDto, 'url' | 'thumbUrl'> {
    const url =
      bundledPhoto(this.rootFolder, publicId, this.config.webBase) ?? this.presignGet(publicId);
    return { url, thumbUrl: url };
  }

  videoUrls(publicId: string): Pick<ImageDto, 'url' | 'thumbUrl'> {
    // No poster frame without a transcoder: the player shows its own.
    const url = this.presignGet(publicId);
    return { url, thumbUrl: url };
  }

  fileUrls(
    publicId: string,
    kind: 'IMAGE' | 'FILE',
    extra: { format?: string | null } = {},
  ): FileUrls {
    const url = this.presignGet(publicId);
    const name = `download${extra.format ? `.${extra.format}` : ''}`;
    return {
      url,
      // Only photos have a picture to show; a PDF has no preview without a renderer.
      thumbUrl: kind === 'IMAGE' ? url : null,
      previewUrl: kind === 'IMAGE' ? url : null,
      downloadUrl: this.presignGet(publicId, new Date(), `attachment; filename="${name}"`),
    };
  }

  /** `DeleteObject` answers 204 whether or not the key existed, so a missing file is not an error. */
  async deleteAsset(publicId: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.config.bucket, Key: publicId }),
      );
    } catch {
      throw AppError.unavailable('Could not remove the file. Try again.');
    }
  }
}
