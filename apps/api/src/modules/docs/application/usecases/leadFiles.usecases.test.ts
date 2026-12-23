import { describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors/AppError.js';
import { admin, designer, FakeFiles, tech, world } from '../testing/fakes.js';
import type { ActorRef } from '../../domain/ports.js';
import { LeadFilesUseCases, type LeadFilesSource } from './leadFiles.usecases.js';

const doc = {
  projectId: 'lead1',
  folderId: null,
  name: 'Site sketch.pdf',
  originalName: 'Site sketch.pdf',
  publicId: 'root/leads/lead1/docs/a',
  kind: 'FILE' as const,
  resourceType: 'raw' as const,
  format: 'pdf',
  bytes: 10,
  visibility: 'TEAM' as const,
  uploadedById: 'admin1',
};
const estimate = {
  kind: 'ESTIMATE' as const,
  publicId: 'root/leads/lead1/estimate/b',
  fileName: 'Quote.xlsx',
  mediaKind: 'FILE' as const,
  resourceType: 'raw' as const,
  format: null,
  bytes: 20,
};

async function setup(mayOpen: (actor: ActorRef) => boolean = () => true) {
  const w = world();
  const leadDocs = new FakeFiles();
  await leadDocs.createIfNew(doc);
  const source: LeadFilesSource = {
    leadOf: async () => 'lead1',
    assertMayOpen: async (actor) => {
      if (!mayOpen(actor)) throw AppError.notFound('Lead not found.');
    },
    workFiles: async () => [estimate],
  };
  const uc = new LeadFilesUseCases(
    w.access,
    w.files,
    w.folders,
    leadDocs,
    source,
    w.projects,
    w.storage,
  );
  return { w, uc, leadDocs };
}

describe('linking a lead’s files into its project', () => {
  it('lists the lead documents and work files, and links them once without copying', async () => {
    const { w, uc, leadDocs } = await setup();
    const before = await uc.list(admin, 'proj1');
    expect(before.map((f) => [f.source, f.added])).toEqual([
      ['DOCUMENT', false],
      ['ESTIMATE', false],
    ]);

    const publicIds = before.map((f) => f.publicId);
    expect(await uc.add(admin, 'proj1', { publicIds })).toBe(2);
    expect(await uc.add(admin, 'proj1', { publicIds })).toBe(0);
    expect((await uc.list(admin, 'proj1')).every((f) => f.added)).toBe(true);

    const linked = w.files.rows;
    expect(linked.map((f) => [f.publicId, f.visibility, f.restricted])).toEqual([
      [doc.publicId, 'TEAM', false],
      [estimate.publicId, 'TEAM', true],
    ]);
    expect(linked[1]?.format).toBe('xlsx');
    expect(leadDocs.rows).toHaveLength(1);
  });

  it('keeps the estimate from people who may not see money', async () => {
    const { uc } = await setup();
    expect((await uc.list(tech, 'proj1')).map((f) => f.source)).toEqual(['DOCUMENT']);
    await expect(uc.add(tech, 'proj1', { publicIds: [estimate.publicId] })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('refuses a file that is not on this lead, and someone who may not open the lead', async () => {
    const { uc, w } = await setup((actor) => actor.id !== designer.id);
    await expect(
      uc.add(admin, 'proj1', { publicIds: ['root/leads/lead2/docs/x'] }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.list(designer, 'proj1')).rejects.toMatchObject({ statusCode: 404 });
    expect(w.files.rows).toHaveLength(0);
  });
});
