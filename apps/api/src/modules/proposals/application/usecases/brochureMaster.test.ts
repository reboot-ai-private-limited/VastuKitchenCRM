import { describe, it, expect } from 'vitest';
import {
  brochureLibrarySchema,
  missingBrochureFields,
  personalizeBrochure,
  TRACKED_BROCHURE_KEY,
} from '@vastu/contracts';
import { sales1, world, fakeStorage } from '../testing/fakes.js';
import { CreateProposalUseCase } from './createProposal.usecase.js';
import { ProposalFilesUseCases } from './proposalFiles.usecase.js';
import { brochureLibrary } from '../../infrastructure/brochureLibrary.js';

const entry = {
  id: '50000000-1111-4111-9111-000000000001',
  title: 'Kitchen for {{customer_name}}',
  description: '{{customer_number}} · {{sales_name}} · {{sales_number}} · {{finish}}',
  active: true,
  videos: [{ label: 'Tour', url: 'https://youtu.be/12345_abc-D' }],
  files: [
    { kind: 'IMAGE' as const, name: 'Cover', publicId: 'test/brochure-master/cover', bytes: 123 },
  ],
};
const lib = { revision: 1, templateId: 'wa', links: { Website: 'example.org' }, entries: [entry] };
describe('brochure master', () => {
  it('fills common variables and flags custom fields for review', () => {
    const result = personalizeBrochure(
      entry,
      { name: 'Sam', phone: '123' },
      { name: 'Dev', phone: '456' },
    );
    expect(result).toEqual({
      title: 'Kitchen for Sam',
      description: '123 · Dev · 456 · {{finish}}',
    });
    expect(missingBrochureFields(result.title, result.description)).toBe('finish');
  });
  it('validates covers, common links and asset ownership', async () => {
    expect(brochureLibrarySchema.safeParse(lib).success).toBe(true);
    expect(
      brochureLibrarySchema.safeParse({ ...lib, links: { Website: 'javascript:void(0)' } }).success,
    ).toBe(false);
    expect(
      brochureLibrarySchema.safeParse({ ...lib, entries: [{ ...entry, files: [] }] }).success,
    ).toBe(false);
    await expect(
      brochureLibrary(fakeStorage).save({
        ...lib,
        entries: [
          { ...entry, files: [{ ...entry.files[0]!, publicId: 'test/proposals/private' }] },
        ],
      }),
    ).rejects.toThrow(/Brochure Master/);
  });
  it('creates separate tracked snapshots and protects shared files on removal', async () => {
    const w = world(() => new Date('2026-11-10T10:00:00Z'));
    const create = new CreateProposalUseCase(
      w.proposals,
      w.gateway,
      w.numbers,
      w.tokens,
      w.settings,
      w.templates,
      w.now,
      undefined,
      async () => entry,
    );
    const input = {
      leadId: 'lead1',
      kind: 'BROCHURE' as const,
      templateKey: TRACKED_BROCHURE_KEY,
      brochureMaster: { id: entry.id, revision: 1 },
      title: 'Kitchen',
      notes: 'Oak',
      items: [],
      discount: 0,
      gstPercent: 0 as const,
    };
    await expect(create.execute(sales1, { ...input, notes: '{{finish}}' })).rejects.toThrow(
      /Complete/,
    );
    const a = await create.execute(sales1, input);
    const b = await create.execute(sales1, { ...input, notes: 'Teak', brochureVideos: [] });
    expect(a.template.brochureVideos).toEqual(entry.videos);
    expect(b.template.brochureVideos).toBeUndefined();
    expect(a.token).not.toBe(b.token);
    expect(a.notes).toBe('Oak');
    const photos = new ProposalFilesUseCases(w.access, w.proposals, fakeStorage, w.views);
    const folder = 'test/proposals/' + b.id;
    const file = { name: 'Gallery', kind: 'IMAGE' as const, publicId: folder + '/original' };
    await expect(photos.add(sales1, b.id, { ...file, format: 'jpg' })).rejects.toThrow(/WebP/);
    const gallery = await photos.add(sales1, b.id, { ...file, format: 'webp' });
    expect(gallery.files.at(-1)).toMatchObject({
      format: 'webp',
      url: 'img:' + file.publicId,
      previewUrl: 'img:' + file.publicId,
    });
    expect(a.files[0]?.id).not.toBe(b.files[0]?.id);
    await new ProposalFilesUseCases(w.access, w.proposals, fakeStorage, w.views).remove(
      sales1,
      a.id,
      a.files[0]!.id,
    );
    expect(fakeStorage.deleted).not.toContain(entry.files[0]!.publicId);
    expect(b.files[0]?.publicId).toBe(entry.files[0]!.publicId);
  });
});
