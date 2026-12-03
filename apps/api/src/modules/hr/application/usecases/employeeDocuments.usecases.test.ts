import { describe, expect, it } from 'vitest';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { DocType, EmployeeDocument, HrAuditEntry, StaffRecord } from '../../domain/ports.js';
import { EmployeeDocumentUseCases } from './employeeDocuments.usecases.js';

const ROOT = 'vastu-test';
const member = { id: 'u1', name: 'Asha' } as StaffRecord;
const HR = { id: 'hr1', canViewAll: true, canEdit: true };
const SELF = { id: 'u1', canViewAll: false, canEdit: false };
const OTHER = { id: 'u2', canViewAll: false, canEdit: false };

const kind = (over: Partial<DocType>): DocType => ({ id: 'k', name: 'K', hasNumber: false, numberLabel: null, numberPattern: null, minImages: 0, maxImages: 1, required: false, active: true, custom: false, order: 1, ...over });
const AADHAAR = kind({ id: 'aad', name: 'Aadhaar card', hasNumber: true, numberLabel: 'Aadhaar number', numberPattern: '^\\d{12}$', minImages: 2, maxImages: 2, required: true });
const OTHER_KIND = kind({ id: 'oth', name: 'Other (type the name)', custom: true, maxImages: 3, order: 99 });
const OFF = kind({ id: 'off', name: 'Old', active: false });

function setup() {
  const rows: EmployeeDocument[] = [];
  const deleted: string[] = [];
  const audit: HrAuditEntry[] = [];
  const types = [AADHAAR, OTHER_KIND, OFF];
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
      setNumber: async (_u, ids, number) => void rows.filter((r) => ids.includes(r.id)).forEach((r) => (r.number = number)),
      removeAll: async (u) => {
        const mine = rows.filter((r) => r.userId === u);
        for (const m of mine) rows.splice(rows.indexOf(m), 1);
        return mine.map((m) => m.publicId);
      },
    },
    { list: async () => types, find: async (id) => types.find((t) => t.id === id) ?? null, create: async () => AADHAAR, update: async () => AADHAAR },
    storage,
    { all: async () => [member], one: async (id) => (id === 'u1' ? member : null) },
    { names: async (ids) => new Map(ids.map((i) => [i, `N-${i}`])) },
    { record: async (e) => void audit.push({ ...e, id: String(audit.length) }), list: async () => [] },
    { now: () => new Date('2026-12-03T05:00:00Z') },
  );
  return { uc, rows, deleted, audit };
}
const upload = (over = {}) => ({ typeId: 'aad', publicId: `${ROOT}/hr/u1/documents/abc`, format: 'jpg', originalName: 'front.jpg', bytes: 200_000, ...over });
const pid = (n: string) => `${ROOT}/hr/u1/documents/${n}`;

describe('employee documents', () => {
  it('hands out a ticket into their own folder, and only to HR', async () => {
    const { uc } = setup();
    expect((await uc.ticket(HR, 'u1')).fields['folder']).toBe(`${ROOT}/hr/u1/documents`);
    await expect(uc.ticket(SELF, 'u1')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('keeps the images of one kind together, with its number, and audits it', async () => {
    const { uc, audit } = setup();
    const first = await uc.add(HR, 'u1', upload({ number: '1234 1234 1234' }));
    expect(first).toMatchObject({ typeId: 'aad', typeName: 'Aadhaar card', number: '123412341234' });
    expect(first.files).toHaveLength(1);
    const second = await uc.add(HR, 'u1', upload({ publicId: pid('back'), originalName: 'back.jpg' }));
    expect(second.key).toBe(first.key);
    expect(second.files.map((f) => f.label)).toEqual(['front.jpg', 'back.jpg']);
    expect(second.number).toBe('123412341234');
    expect(second.files[0]).toMatchObject({ uploadedByName: 'N-hr1', url: `https://cdn/${ROOT}/hr/u1/documents/abc` });
    expect(audit[0]).toMatchObject({ entity: 'employeeDocument', action: 'ADDED' });
    // The same stored file again is not a second image.
    expect((await uc.add(HR, 'u1', upload())).files).toHaveLength(2);
  });

  it('stops at the most images a kind takes', async () => {
    const { uc } = setup();
    await uc.add(HR, 'u1', upload());
    await uc.add(HR, 'u1', upload({ publicId: pid('b') }));
    await expect(uc.add(HR, 'u1', upload({ publicId: pid('c') }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('checks the number against the kind', async () => {
    const { uc } = setup();
    await expect(uc.add(HR, 'u1', upload({ number: '123' }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.setNumber(HR, 'u1', { typeId: 'aad', number: '123412341234' })).rejects.toMatchObject({ statusCode: 404 });
    await uc.add(HR, 'u1', upload());
    expect((await uc.setNumber(HR, 'u1', { typeId: 'aad', number: '999988887777' })).number).toBe('999988887777');
    expect((await uc.setNumber(HR, 'u1', { typeId: 'aad', number: null })).number).toBeNull();
  });

  it('"Other" needs a typed name and keeps one document per name', async () => {
    const { uc } = setup();
    await expect(uc.add(HR, 'u1', upload({ typeId: 'oth' }))).rejects.toMatchObject({ statusCode: 400 });
    await uc.add(HR, 'u1', upload({ typeId: 'oth', customName: 'Driving licence' }));
    await uc.add(HR, 'u1', upload({ typeId: 'oth', customName: 'Voter ID', publicId: pid('v') }));
    const all = await uc.list(HR, 'u1');
    expect(all.map((d) => d.customName)).toEqual(['Driving licence', 'Voter ID']);
  });

  it('refuses a file from elsewhere, a bad format, too big, a switched-off kind, or a non-editor', async () => {
    const { uc } = setup();
    await expect(uc.add(HR, 'u1', upload({ publicId: `${ROOT}/hr/u2/documents/abc` }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ format: 'exe' }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ bytes: 11 * 1024 * 1024 }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ typeId: 'off' }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add(HR, 'u1', upload({ typeId: 'nope' }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(uc.add({ ...HR, canEdit: false }, 'u1', upload())).rejects.toMatchObject({ statusCode: 403 });
  });

  it('shows documents to HR and to the person, not to others', async () => {
    const { uc } = setup();
    await uc.add(HR, 'u1', upload());
    expect(await uc.list(HR, 'u1')).toHaveLength(1);
    expect(await uc.list(SELF, 'u1')).toHaveLength(1);
    await expect(uc.list(OTHER, 'u1')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('says which required kinds are still short of images', async () => {
    const { uc } = setup();
    expect(await uc.missing('u1')).toEqual(['Aadhaar card: 0 of 2 images (step 2).']);
    await uc.add(HR, 'u1', upload());
    expect(await uc.missing('u1')).toEqual(['Aadhaar card: 1 of 2 images (step 2).']);
    await uc.add(HR, 'u1', upload({ publicId: pid('b') }));
    expect(await uc.missing('u1')).toEqual([]);
  });

  it('removing an image deletes the stored file; a discarded draft takes all of them', async () => {
    const { uc, deleted, rows } = setup();
    const d = await uc.add(HR, 'u1', upload());
    const id = d.files[0]!.id;
    await uc.remove(HR, 'u1', id);
    expect(deleted).toEqual([`${ROOT}/hr/u1/documents/abc`]);
    await expect(uc.remove(HR, 'u1', id)).rejects.toMatchObject({ statusCode: 404 });
    await uc.add(HR, 'u1', upload({ publicId: pid('x') }));
    await uc.forget('u1');
    expect(rows).toHaveLength(0);
    expect(deleted).toHaveLength(2);
  });
});
