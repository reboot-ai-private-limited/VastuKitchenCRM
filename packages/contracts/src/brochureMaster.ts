import { brochureVideosSchema } from './brochureVideo.js';
import { z } from 'zod';
import { brochureLinkFields, prepareBrochureLinks } from './brochureLinks.js';
import { addProposalFileBodySchema } from './proposals.js';

export const brochureMasterSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1, 'Enter a brochure title').max(200),
  description: z.string().trim().min(1, 'Enter a description').max(2000),
  active: z.boolean(),
  videos: brochureVideosSchema.optional(),
  files: z
    .array(
      addProposalFileBodySchema.extend({
        kind: z.enum(['IMAGE', 'PDF', 'VIDEO']),
        previewId:z.string().min(1).max(300).optional(), // Existing two-file entries only.
        bytes: z
          .number()
          .int()
          .positive()
          .max(60 * 1024 * 1024),
        resourceType: z.enum(['raw', 'image']).optional(),
      }),
    )
    .max(40)
    .refine((files) => files.some((f) => f.kind === 'IMAGE'), 'Add a cover image'),
});
export type BrochureMaster = z.infer<typeof brochureMasterSchema>;
export const brochureLibrarySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    templateId: z.string().max(200),
    links: z.record(z.enum(brochureLinkFields), z.string().max(1000)),
    entries: z.array(brochureMasterSchema).max(100),
  })
  .superRefine((lib, ctx) => {
    if (new Set(lib.entries.map((e) => e.id)).size !== lib.entries.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate brochure ID' });
    for (const text of ['', ...lib.entries.map((e) => e.description)]) {
      const { error } = prepareBrochureLinks(text, lib.links);
      if (error) {
        ctx.addIssue({ code: 'custom', message: error });
        break;
      }
    }
  });
export type BrochureLibrary = z.infer<typeof brochureLibrarySchema>;
export type BrochureLibraryView = BrochureLibrary & {
  urls: Record<string, string>;
  company?: { name: string; phone: string };
};
export const brochureVariables = [
  'customer_name',
  'customer_number',
  'sales_name',
  'sales_number',
] as const;
export function personalizeBrochure(
  entry: Pick<BrochureMaster, 'title' | 'description'>,
  customer: { name: string; phone: string },
  sales?: { name: string; phone: string } | null,
) {
  const values: Record<string, string> = {
    customer_name: customer.name,
    customer_number: customer.phone,
    sales_name: sales?.name ?? '',
    sales_number: sales?.phone ?? '',
  };
  const fill = (text: string) =>
    text.replace(/\{\{\s*(\w+)\s*\}\}/g, (raw, key: string) =>
      Object.hasOwn(values, key) && values[key] ? values[key] : raw,
    );
  return { title: fill(entry.title), description: fill(entry.description) };
}
export function missingBrochureFields(title: string, description: string) {
  return [
    ...new Set(
      Array.from((title + ' ' + description).matchAll(/\{\{\s*(\w+)\s*\}\}/g), (m) => m[1]),
    ),
  ].join(', ');
}

// These public catalogue IDs were saved with the original Vaastu storage prefix.
// Their files ship with the web app and never need a signed storage URL.
const catalogPhotos = new Set([
  'compact-modular-kitchen.webp',
  'contemporary-island-kitchen.webp',
  'island-modular-kitchen.webp',
  'l-shaped-modular-kitchen.webp',
  'luxury-modular-kitchen-with-display-cabinet.webp',
  'modern-parallel-kitchen.webp',
  'parallel-kitchen.webp',
  'u-shaped-kitchen.webp',
  'u-shaped-modular-kitchen.webp',
]);
export function brochureCatalogPath(id: string) {
  const file = id.split('/').at(-1);
  if (!file?.startsWith('catalog-') || !id.endsWith('/brochure-master/' + file)) return null;
  const name = file.slice('catalog-'.length);
  return catalogPhotos.has(name) ? '/images/modular-kitchen/' + name : null;
}
