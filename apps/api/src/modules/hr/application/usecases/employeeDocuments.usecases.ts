import {
  HR_DOCUMENT_FORMATS,
  HR_DOCUMENT_MAX_MB,
  type EmployeeDocumentDto,
  type RegisterDocumentBodyDto,
  type SetDocumentNumberBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { hrDocumentsFolder, isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { documentKey, groupDocuments, missingDocuments, numberProblem, type DocumentGroup } from '../../domain/documents.js';
import type { DocType, DocTypeRepositoryPort, EmployeeDocument, EmployeeDocumentRepositoryPort, HrAuditPort, PeopleNamesPort, StaffDirectoryPort } from '../../domain/ports.js';

export interface DocumentViewer {
  id: string;
  /** May see everyone's HR record (Employees: view). */
  canViewAll: boolean;
  /** May add and remove documents (Employees: edit). */
  canEdit: boolean;
}

const MB = 1024 * 1024;

/** A number as kept: capitals, no spaces ("abcde 1234 f" → "ABCDE1234F"). */
const tidyNumber = (n: string): string => n.replace(/\s+/g, '').toUpperCase();

/**
 * A person's documents: one per kind in the document master (Aadhaar, PAN…), each with its
 * images, and a number when the kind has one. "Other" is typed by name. Kept on the HR record.
 */
export class EmployeeDocumentUseCases {
  constructor(
    private readonly repo: EmployeeDocumentRepositoryPort,
    private readonly types: DocTypeRepositoryPort,
    private readonly storage: StoragePort,
    private readonly staff: StaffDirectoryPort,
    private readonly people: PeopleNamesPort,
    private readonly audit: HrAuditPort,
    private readonly clock: { now(): Date },
  ) {}

  private async person(userId: string) {
    const p = await this.staff.one(userId);
    if (!p) throw AppError.notFound('No such staff member.');
    return p;
  }

  private async view(groups: DocumentGroup[], userId: string): Promise<EmployeeDocumentDto[]> {
    const rows = groups.flatMap((g) => g.files);
    const names = await this.people.names(rows.flatMap((r) => (r.uploadedById ? [r.uploadedById] : [])));
    return groups.map((g) => ({
      key: g.key,
      userId,
      typeId: g.typeId,
      typeName: g.typeName,
      customName: g.customName,
      number: g.number,
      files: g.files
        .slice()
        .sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime())
        .map((r) => {
          const u = this.storage.fileUrls(r.publicId, r.format === 'pdf' ? 'FILE' : 'IMAGE', { resourceType: r.resourceType, format: r.format });
          return {
            id: r.id,
            label: r.label,
            format: r.format,
            bytes: r.bytes,
            url: u.url,
            thumbUrl: u.thumbUrl,
            downloadUrl: u.downloadUrl,
            uploadedByName: r.uploadedById ? (names.get(r.uploadedById) ?? null) : null,
            uploadedAt: r.uploadedAt.toISOString(),
          };
        }),
    }));
  }

  async list(viewer: DocumentViewer, userId: string): Promise<EmployeeDocumentDto[]> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    await this.person(userId);
    return this.view(groupDocuments(await this.repo.forUser(userId)), userId);
  }

  async ticket(viewer: DocumentViewer, userId: string): Promise<UploadTicketDto> {
    if (!viewer.canEdit) throw AppError.forbidden();
    await this.person(userId);
    return this.storage.signFileUpload(hrDocumentsFolder(this.storage.rootFolder, userId));
  }

  private async kind(typeId: string, customName: string | undefined): Promise<{ type: DocType; custom: string | null }> {
    const type = await this.types.find(typeId);
    if (!type || !type.active) throw AppError.badRequest('Choose a document type from the list.', [{ path: ['typeId'], message: 'Unknown or switched off' }]);
    const custom = type.custom ? (customName?.trim() ?? '') : '';
    if (type.custom && !custom) throw AppError.badRequest('Type a name for this document.', [{ path: ['customName'], message: 'Required' }]);
    return { type, custom: custom || null };
  }

  /** Adds one image to the person's document of that kind (starting it if needed). */
  async add(viewer: DocumentViewer, userId: string, input: RegisterDocumentBodyDto): Promise<EmployeeDocumentDto> {
    if (!viewer.canEdit) throw AppError.forbidden();
    const person = await this.person(userId);
    const { type, custom } = await this.kind(input.typeId, input.customName);
    if (!isInFolder(input.publicId, hrDocumentsFolder(this.storage.rootFolder, userId))) {
      throw AppError.badRequest('This file was not uploaded for this person.', [{ path: ['publicId'], message: 'Upload it from their record' }]);
    }
    if (!(HR_DOCUMENT_FORMATS as readonly string[]).includes(input.format)) {
      throw AppError.badRequest('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).', [{ path: ['format'], message: `.${input.format} files are not accepted` }]);
    }
    if (input.bytes > HR_DOCUMENT_MAX_MB * MB) {
      throw AppError.badRequest(`Files can be at most ${HR_DOCUMENT_MAX_MB} MB.`, [{ path: ['bytes'], message: `Larger than ${HR_DOCUMENT_MAX_MB} MB` }]);
    }
    const number = input.number ? tidyNumber(input.number) : null;
    if (number) {
      const problem = numberProblem(type, number);
      if (problem) throw AppError.badRequest(problem, [{ path: ['number'], message: problem }]);
    }
    const key = documentKey(type.id, custom);
    const all = await this.repo.forUser(userId);
    const mine = all.filter((r) => r.typeId && documentKey(r.typeId, r.customName) === key);
    // Registering the same stored file again is a no-op, not a second image.
    if (!mine.some((r) => r.publicId === input.publicId) && mine.length >= type.maxImages) {
      throw AppError.badRequest(`${type.name} takes at most ${type.maxImages} image${type.maxImages === 1 ? '' : 's'}.`, [{ path: ['publicId'], message: 'Remove one first' }]);
    }
    const at = this.clock.now();
    const saved = await this.repo.add({
      userId,
      typeId: type.id,
      typeName: type.name,
      customName: custom,
      number: number ?? mine.find((r) => r.number)?.number ?? null,
      type: null,
      label: input.originalName,
      publicId: input.publicId,
      format: input.format,
      bytes: input.bytes,
      resourceType: input.resourceType ?? null,
      uploadedById: viewer.id,
      uploadedAt: at,
    });
    if (number) await this.repo.setNumber(userId, [...mine.map((r) => r.id), saved.id], number);
    await this.audit.record({ at, actorId: viewer.id, entity: 'employeeDocument', entityId: userId, action: 'ADDED', before: null, after: { type: type.name, name: custom, person: person.name }, note: null });
    const group = groupDocuments(await this.repo.forUser(userId)).find((g) => g.key === key)!;
    return (await this.view([group], userId))[0]!;
  }

  /** Sets or clears the number on a person's document. */
  async setNumber(viewer: DocumentViewer, userId: string, input: SetDocumentNumberBodyDto): Promise<EmployeeDocumentDto> {
    if (!viewer.canEdit) throw AppError.forbidden();
    await this.person(userId);
    const { type, custom } = await this.kind(input.typeId, input.customName);
    const key = documentKey(type.id, custom);
    const mine = (await this.repo.forUser(userId)).filter((r) => r.typeId && documentKey(r.typeId, r.customName) === key);
    if (mine.length === 0) throw AppError.notFound('Add an image of it first.');
    const number = input.number ? tidyNumber(input.number) : null;
    if (number) {
      const problem = numberProblem(type, number);
      if (problem) throw AppError.badRequest(problem, [{ path: ['number'], message: problem }]);
    }
    await this.repo.setNumber(userId, mine.map((r) => r.id), number);
    await this.audit.record({ at: this.clock.now(), actorId: viewer.id, entity: 'employeeDocument', entityId: userId, action: 'NUMBER', before: { type: type.name }, after: { type: type.name, set: number !== null }, note: null });
    const group = groupDocuments(await this.repo.forUser(userId)).find((g) => g.key === key)!;
    return (await this.view([group], userId))[0]!;
  }

  /** Removes one image (a file). */
  async remove(viewer: DocumentViewer, userId: string, id: string): Promise<void> {
    if (!viewer.canEdit) throw AppError.forbidden();
    const d = await this.repo.find(userId, id);
    if (!d) throw AppError.notFound('No such document.');
    await this.repo.remove(userId, id);
    await this.storage.deleteAsset(d.publicId);
    await this.audit.record({ at: this.clock.now(), actorId: viewer.id, entity: 'employeeDocument', entityId: userId, action: 'REMOVED', before: { type: d.typeName, label: d.label }, after: null, note: null });
  }

  /** What a draft still needs to go live (required kinds short of images). */
  async missing(userId: string): Promise<string[]> {
    return missingDocuments(await this.types.list(), await this.repo.forUser(userId));
  }

  /** A discarded draft: its files go too. */
  async forget(userId: string): Promise<void> {
    for (const publicId of await this.repo.removeAll(userId)) await this.storage.deleteAsset(publicId);
  }
}
