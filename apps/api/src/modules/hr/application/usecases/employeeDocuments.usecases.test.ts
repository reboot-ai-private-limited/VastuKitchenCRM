import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { EmployeeDocument, HrAuditEntry, StaffRecord } from '../../domain/ports.js';
import { EmployeeDocumentUseCases } from './employeeDocuments.usecases.js';

const ROOT = 'vastu-test';
const member = { id: 'u1', name: 'Asha' } as StaffRecord;
const HR = { id: 'hr1', canViewAll: true, canEdit: true };
const SELF = { id: 'u1', canViewAll: false, canEdit: false };
const OTHER = { id: 'u2', canViewAll: false, canEdit: false };

function setup() {
  const rows: EmployeeDocument[] = [];
  const deleted: string[] = [];
  const audit: HrAuditEntry[] = [];
  const storage = {
    rootFolder: ROOT,
    signFileUpload: (folder: string) => ({ url: 'https://upload', method: 'POST', fileField: 'file', fields: { folder }, expiresAt: 'x' }),
    fileUrls: (id: string) => ({ url: `https://cdn/${id}`, thumbUrl: null, downloadUrl: `https://cdn/${id}?dl` }),
    deleteAsset: async (id: string) => void deleted.push(id),
  } as unknown as StoragePort;
  const uc = new EmployeeDocumentUseCases(
    {
      forUser: async (u) => rows.filter((r) => r.userId === u),
      count: async (u) => rows.filter((r) => r.userId === u).length,
      find: async (u, id) => rows.find((r) => r.userId === u && r.id === id) ?? null,
      add: async (d) => {
        const have = rows.find((r) => r.publicId === d.publicId);
        if (have) return have;
        const r = { ...d, id: `d${rows.length + 1}` };
        rows.push(r);
        return r;
      },
      remove: async (u, id) => {
        const i = rows.findIndex((r) => r.userId === u && r.id === id);
        if (i < 0) return false;
        rows.splice(i, 1);
        return true;
      },
      removeAll: async (u) => {
        const mine = rows.filter((r) => r.userId === u);
        for (const m of mine) rows.splice(rows.indexOf(m), 1);
        return mine.map((m) => m.publicId);
      },
    },
    storage,
    { all: async () => [member], one: async (id) => (id === 'u1' ? member : null) },
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async (e) => void audit.push({ ...e, id: String(audit.length) }), list: async () => [] },
    { now: () => new Date('2026-12-03T05:00:00Z') },
  );
  return { uc, rows, deleted, audit };
}
const upload = (over = {}) => ({ type: 'ID_PROOF' as const, publicId: `${ROOT}/hr/u1/documents/abc`, format: 'pdf', originalName: 'aadhaar.pdf', bytes: 200_000, ...over });

describe('employee documents', () => {
  it('hands out a ticket into their own folder, and only to HR', async () => {
    const { uc } = setup();
    expect((await uc.ticket(HR, 'u1')).fields['folder']).toBe(`${ROOT}/hr/u1/documents`);
    await expect(uc.ticket(SELF, 'u1')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('keeps a file uploaded for them, named, with who added it, and audits it', async () => {
    const { uc, audit } = setup();
    const d = await uc.add(HR, 'u1', upload({ label: 'Aadhaar front' }));
    expect(d).toMatchObject({ label: 'Aadhaar front', type: 'ID_PROOF', uploadedByName: 'N-hr1', url: `https://cdn/${ROOT}/hr/u1/documents/abc` });
    expect((await uc.add(HR, 'u1', upload({ label: undefined }))).id).toBe(d.id);
    expect(audit[0]).toMatchObject({ entity: 'employeeDocument', action: 'ADDED' });
  });

  it('refuses a file from somewhere else, a wrong type, or too big', async () => {
    const { uc } = setup();
    await expect(uc.add(HR, 'u1', upload({ publicId: `${ROOT}/hr/u2/documents/abc` }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ format: 'exe' }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ bytes: 11 * 1024 * 1024 }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add({ ...HR, canEdit: false }, 'u1', upload())).rejects.toMatchObject({ statusCode: 403 });
  });

  it('shows documents to HR and to the person, not to others', async () => {
    const { uc } = setup();
    await uc.add(HR, 'u1', upload());
    expect(await uc.list(HR, 'u1')).toHaveLength(1);
    expect(await uc.list(SELF, 'u1')).toHaveLength(1);
    await expect(uc.list(OTHER, 'u1')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('removing deletes the stored file; a discarded draft takes all of them', async () => {
    const { uc, deleted, rows } = setup();
    const d = await uc.add(HR, 'u1', upload());
    await uc.remove(HR, 'u1', d.id);
    expect(deleted).toEqual([`${ROOT}/hr/u1/documents/abc`]);
    await expect(uc.remove(HR, 'u1', d.id)).rejects.toMatchObject({ statusCode: 404 });
    await uc.add(HR, 'u1', upload({ publicId: `${ROOT}/hr/u1/documents/x` }));
    await uc.forget('u1');
    expect(rows).toHaveLength(0);
    expect(deleted).toHaveLength(2);
  });
});
