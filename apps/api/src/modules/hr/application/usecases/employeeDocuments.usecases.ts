import {
  HR_DOCUMENT_FORMATS,
  HR_DOCUMENT_MAX_MB,
  type EmployeeDocumentDto,
  type RegisterDocumentBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { hrDocumentsFolder, isInFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { EmployeeDocument, EmployeeDocumentRepositoryPort, HrAuditPort, PeopleNamesPort, StaffDirectoryPort } from '../../domain/ports.js';

export interface DocumentViewer {
  id: string;
  /** May see everyone's HR record (Employees: view). */
  canViewAll: boolean;
  /** May add and remove documents (Employees: edit). */
  canEdit: boolean;
}

const MB = 1024 * 1024;

/** ID proofs, address proofs, the offer letter: kept on the person's HR record. */
export class EmployeeDocumentUseCases {
  constructor(
    private readonly repo: EmployeeDocumentRepositoryPort,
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

  private async view(rows: EmployeeDocument[]): Promise<EmployeeDocumentDto[]> {
    const names = await this.people.names(rows.flatMap((r) => (r.uploadedById ? [r.uploadedById] : [])));
    return rows.map((r) => {
      const kind = r.format === 'pdf' ? 'FILE' : 'IMAGE';
      const u = this.storage.fileUrls(r.publicId, kind, { resourceType: r.resourceType, format: r.format });
      return {
        id: r.id,
        userId: r.userId,
        type: r.type,
        label: r.label,
        format: r.format,
        bytes: r.bytes,
        url: u.url,
        thumbUrl: u.thumbUrl,
        downloadUrl: u.downloadUrl,
        uploadedByName: r.uploadedById ? (names.get(r.uploadedById) ?? null) : null,
        uploadedAt: r.uploadedAt.toISOString(),
      };
    });
  }

  async list(viewer: DocumentViewer, userId: string): Promise<EmployeeDocumentDto[]> {
    if (!viewer.canViewAll && viewer.id !== userId) throw AppError.forbidden();
    await this.person(userId);
    return this.view(await this.repo.forUser(userId));
  }

  async ticket(viewer: DocumentViewer, userId: string): Promise<UploadTicketDto> {
    if (!viewer.canEdit) throw AppError.forbidden();
    await this.person(userId);
    return this.storage.signFileUpload(hrDocumentsFolder(this.storage.rootFolder, userId));
  }

  async add(viewer: DocumentViewer, userId: string, input: RegisterDocumentBodyDto): Promise<EmployeeDocumentDto> {
    if (!viewer.canEdit) throw AppError.forbidden();
    const person = await this.person(userId);
    if (!isInFolder(input.publicId, hrDocumentsFolder(this.storage.rootFolder, userId))) {
      throw AppError.badRequest('This file was not uploaded for this person.', [{ path: ['publicId'], message: 'Upload it from their record' }]);
    }
    if (!(HR_DOCUMENT_FORMATS as readonly string[]).includes(input.format)) {
      throw AppError.badRequest('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).', [{ path: ['format'], message: `.${input.format} files are not accepted` }]);
    }
    if (input.bytes > HR_DOCUMENT_MAX_MB * MB) {
      throw AppError.badRequest(`Files can be at most ${HR_DOCUMENT_MAX_MB} MB.`, [{ path: ['bytes'], message: `Larger than ${HR_DOCUMENT_MAX_MB} MB` }]);
    }
    const at = this.clock.now();
    const saved = await this.repo.add({
      userId,
      type: input.type,
      label: input.label?.trim() || input.originalName,
      publicId: input.publicId,
      format: input.format,
      bytes: input.bytes,
      resourceType: input.resourceType ?? null,
      uploadedById: viewer.id,
      uploadedAt: at,
    });
    await this.audit.record({ at, actorId: viewer.id, entity: 'employeeDocument', entityId: userId, action: 'ADDED', before: null, after: { type: saved.type, label: saved.label, person: person.name }, note: null });
    return (await this.view([saved]))[0]!;
  }

  async remove(viewer: DocumentViewer, userId: string, id: string): Promise<void> {
    if (!viewer.canEdit) throw AppError.forbidden();
    const d = await this.repo.find(userId, id);
    if (!d) throw AppError.notFound('No such document.');
    await this.repo.remove(userId, id);
    await this.storage.deleteAsset(d.publicId);
    await this.audit.record({ at: this.clock.now(), actorId: viewer.id, entity: 'employeeDocument', entityId: userId, action: 'REMOVED', before: { type: d.type, label: d.label }, after: null, note: null });
  }

  /** A discarded draft: its files go too. */
  async forget(userId: string): Promise<void> {
    for (const publicId of await this.repo.removeAll(userId)) await this.storage.deleteAsset(publicId);
  }
}
