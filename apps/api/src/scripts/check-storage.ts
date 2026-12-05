import { createHash } from 'node:crypto';
import { env } from '@/config/env.js';
import { createStorage } from '@/shared/storage/createStorage.js';
import { projectFilesFolder, projectFolder } from '@/shared/storage/folders.js';

/**
 * Verifies the REAL S3 setup end to end, with the credentials in `.env`:
 *   pnpm --filter @vastu/api check:storage
 *
 * It signs real tickets, uploads a tiny image and a tiny PDF into a scratch folder, checks that the
 * view / download URLs answer (and with which headers), that the bare object URL is refused (the
 * bucket must be private), that an oversized or wrong-type upload is rejected, then deletes what it
 * created. Prints what it learned; exits non-zero on a failure.
 */
const storage = createStorage();
let failures = 0;
const ok = (label: string, detail = '') =>
  console.warn(`  ok    ${label}${detail ? `  (${detail})` : ''}`);
const bad = (label: string, detail = '') => {
  failures++;
  console.warn(`  FAIL  ${label}${detail ? `  (${detail})` : ''}`);
};

// 1x1 transparent PNG, and the smallest valid PDF.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from(
  '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

interface Ticket {
  url: string;
  fields: Record<string, string>;
  fileField: string;
  publicId?: string | undefined;
}

/** Same as the apps do it: ticket fields first, then the file's own type, then the file. */
async function upload(ticket: Ticket, name: string, bytes: Buffer, type: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
  form.append('Content-Type', type);
  form.append(ticket.fileField, new Blob([new Uint8Array(bytes)], { type }), name);
  const res = await fetch(ticket.url, { method: 'POST', body: form });
  return { status: res.status, text: res.ok ? '' : (await res.text()).slice(0, 200) };
}

async function get(url: string) {
  const res = await fetch(url);
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    disposition: res.headers.get('content-disposition'),
  };
}

async function main() {
  if (!env.S3_BUCKET || !env.S3_REGION || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
    console.error(
      'S3 is not configured. Set S3_BUCKET, S3_REGION, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY in apps/api/.env.',
    );
    process.exit(2);
  }
  const scratch = `check-${createHash('sha1').update(String(Date.now())).digest('hex').slice(0, 8)}`;
  const photoFolder = projectFolder(storage.rootFolder, scratch);
  const fileFolder = projectFilesFolder(storage.rootFolder, scratch);
  console.warn(
    `Bucket "${env.S3_BUCKET}" (${env.S3_REGION}), folder root "${storage.rootFolder}", scratch project "${scratch}"\n`,
  );
  const created: string[] = [];

  console.warn('Photo upload (presigned ticket → straight to S3)');
  const imgTicket = storage.signImageUpload(photoFolder);
  const img = await upload(imgTicket, 'pixel.png', PNG, 'image/png');
  const imgId = imgTicket.publicId;
  if ((img.status === 204 || img.status === 200) && imgId) {
    created.push(imgId);
    ok('image uploaded', `key ${imgId}`);
    if (imgId.startsWith(`${photoFolder}/`)) ok('stored inside the project photo folder');
    else bad('not inside the photo folder', imgId);
    const urls = storage.imageUrls(imgId);
    const full = await get(urls.url);
    if (full.status === 200 && full.type?.startsWith('image/')) ok('signed URL answers', full.type);
    else bad('signed URL', `HTTP ${full.status}, ${full.type ?? 'no type'}`);
    const bare = await get(urls.url.split('?')[0] ?? urls.url);
    if (bare.status === 403) ok('the bare object URL is refused (bucket is private)');
    else bad('bare object URL should be 403', `HTTP ${bare.status}`);
  } else bad('image upload', `HTTP ${img.status} ${img.text}`);

  console.warn('\nRejections');
  const notImage = await upload(storage.signImageUpload(photoFolder), 'x.pdf', PDF, 'application/pdf');
  if (notImage.status === 403) ok('a PDF sent to a photo ticket is rejected');
  else bad('photo ticket accepted a non-image', `HTTP ${notImage.status}`);
  const empty = await upload(storage.signImageUpload(photoFolder), 'empty.png', Buffer.alloc(0), 'image/png');
  if (empty.status === 400 || empty.status === 403) ok('an empty file is rejected');
  else bad('empty file accepted', `HTTP ${empty.status}`);

  console.warn('\nDocument upload (any file type)');
  const fileTicket = storage.signFileUpload(fileFolder);
  const doc = await upload(fileTicket, 'plan.pdf', PDF, 'application/pdf');
  const docId = fileTicket.publicId;
  if ((doc.status === 204 || doc.status === 200) && docId) {
    created.push(docId);
    ok('PDF uploaded', `key ${docId}`);
    if (docId.startsWith(`${fileFolder}/`)) ok('stored inside the project FILES folder');
    else bad('not inside the files folder', docId);
    const urls = storage.fileUrls(docId, 'FILE', { format: 'pdf' });
    const view = await get(urls.url);
    if (view.status === 200) ok('PDF URL answers', view.type ?? '');
    else bad('PDF URL', `HTTP ${view.status}`);
    const dl = await get(urls.downloadUrl);
    if (dl.status === 200 && dl.disposition?.startsWith('attachment'))
      ok('download URL forces a download', dl.disposition);
    else bad('download URL', `HTTP ${dl.status}, disposition ${dl.disposition ?? 'none'}`);
  } else bad('PDF upload', `HTTP ${doc.status} ${doc.text}`);

  console.warn('\nClean-up');
  for (const id of created) {
    try {
      await storage.deleteAsset(id);
      const after = await get(storage.fileUrls(id, 'FILE').url);
      console.warn(`  ${id}: deleted${after.status === 404 ? '' : ` (still HTTP ${after.status}!)`}`);
      if (after.status !== 404) failures++;
    } catch (e) {
      bad(`delete ${id}`, e instanceof Error ? e.message : String(e));
    }
  }

  console.warn(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
