import type { ProposalFileDto } from '@vastu/contracts';
import type { StoragePort } from '@/shared/storage/storage.port.js';
import { toWaDigits } from '@vastu/contracts';
import type { Proposal, ProposalFile } from '../../domain/proposal.entity.js';
import type { ActorRef, LeadsGatewayPort } from '../../domain/leadsGateway.port.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { AppError } from '@/shared/errors/AppError.js';

export interface ProposalView {
  proposal: Proposal;
  /** FILES: the files with their URLs. */
  files: ProposalFileDto[];
  createdByName: string | null;
  publicUrl: string | null;
  /** Names of the people on it (creator, WhatsApp senders), by user id. */
  userNames: ReadonlyMap<string, string>;
}

/** Builds the public link and the prefilled WhatsApp message. No I/O, so trivially testable. */
export class ProposalLinks {
  constructor(private readonly webBaseUrl: string) {}

  publicUrl(token: string): string {
    return `${this.webBaseUrl.replace(/\/+$/, '')}/p/${token}`;
  }

  /** The quotation PDF, public and https: WhatsApp fetches it itself when the message is sent. */
  pdfUrl(token: string): string {
    return `${this.webBaseUrl.replace(/\/+$/, '')}/api/public/proposals/${encodeURIComponent(token)}/quotation.pdf`;
  }

  whatsappUrl(proposal: Proposal, companyName: string): string {
    const firstName = proposal.customer.name.split(/\s+/)[0] ?? proposal.customer.name;
    const message =
      `Namaste ${firstName}, here is your ${proposal.kind === 'BROCHURE' ? 'brochure' : 'proposal'} ${proposal.number} ` +
      `from ${companyName}: ${this.publicUrl(proposal.token)}`;
    return `https://wa.me/${toWaDigits(proposal.customer.phone)}?text=${encodeURIComponent(message)}`;
  }
}

/** Loads a proposal the actor may touch: they must be able to access its lead. */
export class ProposalAccess {
  constructor(
    private readonly proposals: ProposalRepositoryPort,
    private readonly leads: LeadsGatewayPort,
  ) {}

  async load(id: string, actor: ActorRef): Promise<Proposal> {
    const proposal = await this.proposals.findById(id);
    if (!proposal) throw AppError.notFound('Proposal not found.');
    // Reported as NOT FOUND when the lead is out of scope, so ids cannot be probed.
    await this.leads.getLead(actor, proposal.leadId);
    return proposal;
  }
}

export class ProposalViewBuilder {
  constructor(
    private readonly directory: UserDirectoryPort,
    private readonly links: ProposalLinks,
    private readonly storage: StoragePort,
  ) {}

  async build(proposals: Proposal[]): Promise<ProposalView[]> {
    const ids = [
      ...new Set(
        proposals.flatMap((p) => [
          p.createdById,
          ...p.whatsappSends.flatMap((w) => (w.byId ? [w.byId] : [])),
        ]),
      ),
    ];
    const names = new Map((await this.directory.find(ids)).map((u) => [u.id, u.name]));
    return proposals.map((proposal) => ({
      proposal,
      files: proposal.files.map((f) => proposalFileDto(this.storage, f)),
      createdByName: names.get(proposal.createdById) ?? null,
      // The link exists only once the proposal has been sent.
      publicUrl: proposal.status === 'SENT' ? this.links.publicUrl(proposal.token) : null,
      userNames: names,
    }));
  }
}

/** A proposal file as the API returns it: its URLs, a thumbnail and a preview where possible. */
export function proposalFileDto(storage: StoragePort, f: ProposalFile): ProposalFileDto {
  const base = {
    id: f.id,
    name: f.name,
    kind: f.kind,
    publicId: f.publicId,
    format: f.format,
    bytes: f.bytes,
  };
  if (f.kind === 'IMAGE') {
    const u = storage.imageUrls(f.publicId);
    const preview = f.previewId ? storage.imageUrls(f.previewId) : u;
    return { ...base, url: u.url, thumbUrl: preview.thumbUrl, previewUrl: preview.url, downloadUrl: u.url };
  }
  if (f.kind === 'VIDEO') {
    const u = storage.videoUrls(f.publicId);
    return { ...base, url: u.url, thumbUrl: u.thumbUrl, previewUrl: null, downloadUrl: u.url };
  }
  const u = storage.fileUrls(f.publicId, 'FILE', {
    resourceType: f.resourceType === 'video' ? null : f.resourceType,
    format: f.format,
  });
  return {
    ...base,
    url: u.url,
    thumbUrl: u.thumbUrl,
    previewUrl: u.previewUrl ?? null,
    downloadUrl: u.downloadUrl,
  };
}
