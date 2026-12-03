import { describe, expect, it } from 'vitest';
import { saveHrDocTypeBodySchema } from '@vastu/contracts';
import type { DocType } from '../../domain/ports.js';
import { STANDARD_DOC_TYPES } from '../../domain/documents.js';
import { DocumentTypeUseCases } from './documentTypes.usecases.js';

function setup() {
  const rows: DocType[] = STANDARD_DOC_TYPES.map((t, i) => ({ ...t, id: `t${i}` }));
  const uc = new DocumentTypeUseCases(
    {
      list: async () => rows,
      find: async (id) => rows.find((r) => r.id === id) ?? null,
      create: async (d) => {
        const r = { ...d, id: `t${rows.length}` };
        rows.push(r);
        return r;
      },
      update: async (id, patch) => {
        const r = rows.find((x) => x.id === id);
        return r ? Object.assign(r, patch) : null;
      },
    },
    { record: async () => undefined, list: async () => [] },
    { now: () => new Date('2026-12-03T00:00:00Z') },
  );
  return { uc, rows };
}
const body = (over = {}) => saveHrDocTypeBodySchema.parse({ name: 'Voter ID', ...over });

describe('document master', () => {
  it('adds a kind after the standard ones, and refuses a duplicate name', async () => {
    const { uc } = setup();
    const t = await uc.create('a1', body({ hasNumber: true, numberLabel: 'EPIC no.', maxImages: 2 }));
    expect(t).toMatchObject({ name: 'Voter ID', custom: false, order: 9, maxImages: 2 });
    await expect(uc.create('a1', body({ name: 'voter id' }))).rejects.toMatchObject({ statusCode: 409 });
  });

  it('edits a kind, but "Other" only changes its limits and whether it is on', async () => {
    const { uc, rows } = setup();
    const aad = rows.find((r) => r.name === 'Aadhaar card')!;
    expect(await uc.update('a1', aad.id, body({ name: 'Aadhaar', required: true, minImages: 2, maxImages: 2 }))).toMatchObject({ name: 'Aadhaar', required: true });
    const other = rows.find((r) => r.custom)!;
    const r = await uc.update('a1', other.id, body({ name: 'Renamed', maxImages: 4 }));
    expect(r).toMatchObject({ name: 'Other (type the name)', maxImages: 4, custom: true });
    await expect(uc.update('a1', 'missing', body())).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rules for the body', () => {
    expect(saveHrDocTypeBodySchema.safeParse({ name: 'X', minImages: 3, maxImages: 2 }).success).toBe(false);
    expect(saveHrDocTypeBodySchema.safeParse({ name: 'X', required: true, minImages: 0 }).success).toBe(false);
    expect(saveHrDocTypeBodySchema.safeParse({ name: 'X', numberPattern: '(' }).success).toBe(false);
  });
});
