import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isInFolder, projectFilesFolder, projectFolder } from './folders.js';
import { S3Storage, sigV4PresignGet } from './s3Storage.adapter.js';
import { UnconfiguredStorage } from './unconfiguredStorage.js';

const config = {
  bucket: 'vastu-dev-files',
  region: 'ap-south-1',
  accessKeyId: 'AKIAEXAMPLE',
  secretAccessKey: 'shh-secret',
  rootFolder: 'vastu-dev',
  maxImageBytes: 10 * 1024 * 1024,
  maxFileBytes: 60 * 1024 * 1024,
};
const storage = new S3Storage(config);
const NOW = new Date('2026-11-11T10:20:30Z');

describe('S3 upload tickets', () => {
  it('fixes the key inside the folder and returns it as publicId', () => {
    const t = storage.signImageUpload('vastu-dev/projects/p1', NOW);
    expect(t.url).toBe('https://vastu-dev-files.s3.ap-south-1.amazonaws.com/');
    expect(t.fields['key']).toBe(t.publicId);
    expect(isInFolder(t.publicId as string, 'vastu-dev/projects/p1')).toBe(true);
    expect(t.expiresAt).toBe('2026-11-11T11:15:30.000Z');
  });

  it('signs a policy that caps size and type, and never leaks the secret', () => {
    const t = storage.signImageUpload('vastu-dev/projects/p1', NOW);
    const policy = JSON.parse(Buffer.from(t.fields['policy'] as string, 'base64').toString());
    expect(policy.conditions).toContainEqual(['content-length-range', 1, config.maxImageBytes]);
    expect(policy.conditions).toContainEqual(['starts-with', '$Content-Type', 'image/']);
    expect(policy.conditions).toContainEqual({ key: t.publicId });
    // Independent re-computation of the SigV4 policy signature.
    const k = (d: string, key: Buffer | string) => createHmac('sha256', key).update(d).digest();
    const signingKey = k('aws4_request', k('s3', k('ap-south-1', k('20261111', 'AWS4shh-secret'))));
    expect(t.fields['x-amz-signature']).toBe(
      createHmac('sha256', signingKey).update(t.fields['policy'] as string).digest('hex'),
    );
    expect(JSON.stringify(t)).not.toContain('shh-secret');
  });

  it('allows any type for documents, with the larger size cap', () => {
    const t = storage.signFileUpload('vastu-dev/projects/p1/files', NOW);
    const policy = JSON.parse(Buffer.from(t.fields['policy'] as string, 'base64').toString());
    expect(policy.conditions).toContainEqual(['starts-with', '$Content-Type', '']);
    expect(policy.conditions).toContainEqual(['content-length-range', 1, config.maxFileBytes]);
  });

  it('gives every upload its own key', () => {
    const a = storage.signFileUpload('f', NOW).publicId;
    const b = storage.signFileUpload('f', NOW).publicId;
    expect(a).not.toBe(b);
  });
});

describe('S3 display URLs', () => {
  it("reproduces AWS's published presigned-GET example exactly", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const url = sigV4PresignGet({
      host: 'examplebucket.s3.amazonaws.com',
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      key: 'test.txt',
      date: new Date('2013-05-24T00:00:00Z'),
      expiresSeconds: 86400,
    });
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(
      'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('escapes keys and the download header the way SigV4 requires', () => {
    const url = new URL(
      storage.presignGet("vastu-dev/p/it's (a) file!.pdf", NOW, 'attachment; filename="d.pdf"'),
    );
    expect(url.pathname).toBe('/vastu-dev/p/it%27s%20%28a%29%20file%21.pdf');
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment; filename="d.pdf"');
  });

  it('keeps the same URL within the hour so clients can cache it, and lasts 6+ hours', () => {
    const a = storage.presignGet('k/1', new Date('2026-11-11T10:00:01Z'));
    const b = storage.presignGet('k/1', new Date('2026-11-11T10:59:59Z'));
    expect(a).toBe(b);
    expect(new URL(a).searchParams.get('X-Amz-Expires')).toBe(String(7 * 3600));
  });

  it('serves photos as thumbnails of themselves, and documents without a preview', () => {
    const u = storage.imageUrls('vastu-dev/projects/p1/abc');
    expect(u.thumbUrl).toBe(u.url);
    const pdf = storage.fileUrls('vastu-dev/projects/p1/files/abc', 'FILE', { format: 'pdf' });
    expect(pdf.thumbUrl).toBeNull();
    expect(pdf.previewUrl).toBeNull();
    expect(decodeURIComponent(pdf.downloadUrl)).toContain('attachment; filename="download.pdf"');
  });
});

describe('unconfigured storage', () => {
  it('refuses to sign when storage is not configured, with a clear message', () => {
    expect(() => new UnconfiguredStorage('vastu').signImageUpload()).toThrowError(/not set up/);
    expect(() => new UnconfiguredStorage('vastu').signFileUpload()).toThrowError(/not set up/);
  });
});

describe('folder rules', () => {
  const folder = projectFolder('vastu-dev', 'p1');
  it('accepts only ids directly inside the project folder', () => {
    expect(isInFolder(`${folder}/abc123`, folder)).toBe(true);
    expect(isInFolder('vastu-dev/projects/p2/abc123', folder)).toBe(false); // another project
    expect(isInFolder('elsewhere/abc123', folder)).toBe(false);
    expect(isInFolder(`${folder}/../p2/abc`, folder)).toBe(false); //          climbing out
    expect(isInFolder(`${folder}/sub/abc`, folder)).toBe(false); //            nested
    expect(isInFolder(`${folder}/`, folder)).toBe(false); //                   empty name
    expect(isInFolder(`${folder}abc`, folder)).toBe(false); //                 prefix trick
  });
});

describe('document folders', () => {
  it('keeps the photo folder and the documents folder apart', () => {
    const photos = projectFolder('vastu-dev', 'p1');
    const files = projectFilesFolder('vastu-dev', 'p1');
    expect(isInFolder(`${files}/doc.pdf`, files)).toBe(true);
    expect(isInFolder(`${files}/doc.pdf`, photos)).toBe(false); // a document id is not a photo id
    expect(isInFolder(`${photos}/a1`, files)).toBe(false); //     and a photo id is not a document id
  });
});

it('serves bundled kitchen photos from the web app with or without S3', () => {
  const webBase = 'https://crm.example.org';
  const id = config.rootFolder + '/brochure-master/catalog-l-shaped-modular-kitchen.webp';
  for (const provider of [
    new UnconfiguredStorage(config.rootFolder, webBase),
    new S3Storage({ ...config, webBase }),
  ]) {
    expect(provider.imageUrls(id).url).toBe(webBase + '/images/modular-kitchen/l-shaped-modular-kitchen.webp');
    expect(provider.imageUrls(id.replace(config.rootFolder, 'Vaastu')).url).toBe(webBase + '/images/modular-kitchen/l-shaped-modular-kitchen.webp');
    expect(provider.imageUrls(id.replace('catalog-', 'catalog-../')).url).not.toContain(webBase);
  }
});
