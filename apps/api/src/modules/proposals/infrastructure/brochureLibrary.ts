import mongoose, { Schema } from 'mongoose';
import { brochureCatalogPath, brochureLibrarySchema, type BrochureLibrary } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isDuplicateKey } from '@/shared/db/mongoErrors.js';
import { isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';

const schema = new Schema(
  {
    _id: String,
    revision: Number,
    templateId: String,
    links: Schema.Types.Mixed,
    entries: [Schema.Types.Mixed],
  },
  { minimize: false },
);
const Library = mongoose.model('BrochureLibrary', schema);
export function brochureLibrary(
  storage: StoragePort,
  company?: () => Promise<{ name: string; phone: string }>,
) {
  const folder = storage.rootFolder + '/brochure-master';
  async function read(): Promise<BrochureLibrary> {
    const doc = await Library.findById('master').lean();
    return doc
      ? brochureLibrarySchema.parse(doc)
      : {
          revision: 0,
          templateId: '',
          links: {
            Instagram: 'https://www.instagram.com/vaastu.kitchen/',
            Website: 'https://www.vaastukitchen.com/',
          },
          entries: [],
        };
  }
  return {
    sign: () => storage.signFileUpload(folder),
    async list(admin: boolean) {
      const lib = await read();
      const entries = lib.entries.filter((e) => admin || e.active);
      const urls = Object.fromEntries(
        entries.flatMap((e) =>
          e.files.map((f) => [
            f.publicId,
            f.kind === 'IMAGE'
              ? storage.imageUrls(f.previewId ?? f.publicId).url
              : f.kind === 'VIDEO'
                ? storage.videoUrls(f.publicId).url
                : storage.fileUrls(f.publicId, 'FILE', {
                    format: 'pdf',
                    resourceType: f.resourceType ?? null,
                  }).url,
          ]),
        ),
      );
      const profile = await company?.();
      return {
        ...lib,
        entries,
        urls,
        ...(profile && { company: { name: profile.name, phone: profile.phone } }),
      };
    },
    async save(lib: BrochureLibrary) {
      if (
        lib.entries.some((e) =>
          e.files.some(
            (f) =>
              (!isInFolder(f.publicId, folder) &&
                !(
                  f.kind === 'IMAGE' &&
                  isInFolder(f.publicId, 'Vaastu/brochure-master') &&
                  brochureCatalogPath(f.publicId)
                )) ||
              (f.previewId && (f.kind !== 'IMAGE' || !isInFolder(f.previewId, folder))),
          ),
        )
      )
        throw AppError.badRequest('Upload these files through Brochure Master.');
      const legacy = lib.entries
        .flatMap((e) => e.files)
        .filter((f) => f.kind === 'IMAGE' && (f.format !== 'webp' || f.previewId));
      if (legacy.length) {
        const existing = (await read()).entries.flatMap((e) => e.files);
        if (
          legacy.some(
            (f) =>
              !existing.some(
                (old) =>
                  old.kind === 'IMAGE' &&
                  old.publicId === f.publicId &&
                  old.previewId === f.previewId &&
                  old.format === f.format,
              ),
          )
        )
          throw AppError.badRequest('New brochure photos must be WebP.');
      }
      const revision = lib.revision + 1;
      try {
        const result = await Library.updateOne(
          { _id: 'master', revision: lib.revision },
          { $set: { ...lib, revision } },
          { upsert: lib.revision === 0 },
        );
        if (result.matchedCount || result.upsertedCount) return { revision };
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
      }
      throw AppError.conflict('Brochure Master changed. Reload before saving.');
    },
    async entry(id: string, revision: number) {
      const lib = await read();
      const entry = lib.entries.find((e) => e.id === id && e.active);
      if (!entry || lib.revision !== revision)
        throw AppError.conflict('Brochure Master changed. Reopen the brochure before sending.');
      return entry;
    },
  };
}
