import { randomUUID } from 'node:crypto';
import {
  MAX_PROPOSAL_FILES,
  type AddProposalFileBodyDto,
  type UploadTicketDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { isInFolder, proposalFolder } from '@/shared/storage/folders.js';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import type { ActorRef } from '../../domain/leadsGateway.port.js';
import type { Proposal } from '../../domain/proposal.entity.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type {
  ProposalAccess,
  ProposalView,
  ProposalViewBuilder,
} from '../services/proposalSupport.js';

/**
 * The files of a PROPOSAL (kind FILES): design images, videos, PDFs, documents, each with a name the
 * customer sees. Files can be added, renamed and removed before or after sending; the customer's
 * link always shows the current set.
 */
export class ProposalFilesUseCases {
  constructor(
    private readonly access: ProposalAccess,
    private readonly proposals: ProposalRepositoryPort,
    private readonly storage: StoragePort,
    private readonly views: ProposalViewBuilder,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async loadFiles(actor: ActorRef, id: string): Promise<Proposal> {
    const p = await this.access.load(id, actor);
    // A proposal holds any files; a brochure holds the photos of its gallery.
    return p;
  }

  private async save(id: string, files: Proposal['files']): Promise<ProposalView> {
    const updated = await this.proposals.setFiles(id, files);
    if (!updated) throw AppError.notFound('Proposal not found.');
    const [view] = await this.views.build([updated]);
    return view!;
  }

  async signUpload(actor: ActorRef, id: string): Promise<UploadTicketDto> {
    await this.loadFiles(actor, id);
    return this.storage.signFileUpload(proposalFolder(this.storage.rootFolder, id));
  }

  async add(actor: ActorRef, id: string, input: AddProposalFileBodyDto): Promise<ProposalView> {
    const p = await this.loadFiles(actor, id);
    if (!isInFolder(input.publicId, proposalFolder(this.storage.rootFolder, id))) {
      throw AppError.badRequest('This file was not uploaded to this proposal.', [
        { path: ['publicId'], message: 'Upload through this proposal' },
      ]);
    }
    if (p.kind === 'BROCHURE' && input.kind === 'IMAGE' && input.format !== 'webp')
      throw AppError.badRequest('Brochure photos must be WebP.');
    if (p.files.length >= MAX_PROPOSAL_FILES)
      throw AppError.badRequest(`A proposal can hold at most ${MAX_PROPOSAL_FILES} files.`);
    return this.save(id, [
      ...p.files,
      {
        id: randomUUID(),
        name: input.name,
        kind: input.kind,
        publicId: input.publicId,
        format: input.format ?? null,
        bytes: input.bytes ?? null,
        resourceType: input.resourceType ?? null,
        byId: actor.id,
        at: this.now(),
      },
    ]);
  }

  async rename(actor: ActorRef, id: string, fileId: string, name: string): Promise<ProposalView> {
    const p = await this.loadFiles(actor, id);
    if (!p.files.some((f) => f.id === fileId)) throw AppError.notFound('File not found.');
    return this.save(
      id,
      p.files.map((f) => (f.id === fileId ? { ...f, name } : f)),
    );
  }

  async remove(actor: ActorRef, id: string, fileId: string): Promise<ProposalView> {
    const p = await this.loadFiles(actor, id);
    const file = p.files.find((f) => f.id === fileId);
    if (!file) throw AppError.notFound('File not found.');
    const view = await this.save(
      id,
      p.files.filter((f) => f.id !== fileId),
    );
    // Master assets are shared by sent snapshots and must outlive individual brochures.
    for (const asset of new Set([file.publicId, file.previewId])) {
      if (
        asset &&
        isInFolder(asset, proposalFolder(this.storage.rootFolder, id)) &&
        !view.proposal.files.some((f) => f.publicId === asset || f.previewId === asset)
      )
        await this.storage.deleteAsset(asset).catch(() => undefined);
    }
    return view;
  }
}
