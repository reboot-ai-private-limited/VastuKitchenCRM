import type { SendProposalWhatsappBodyDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { ActorRef } from '../../domain/leadsGateway.port.js';
import type { ProposalMessengerPort } from '../../domain/proposalMessenger.port.js';
import type { ProposalRepositoryPort } from '../../domain/proposal.repository.port.js';
import type { ProposalSettingsPort } from '../../domain/settings.port.js';
import type { ProposalLinks, ProposalViewBuilder } from '../services/proposalSupport.js';
import type { SendProposalUseCase, SendResult } from './sendProposal.usecase.js';

export interface WhatsappSendResult extends SendResult {
  sentTo: string;
  delivery: 'sent' | 'not_configured';
}

/**
 * Freezes a draft (like "Send"), then sends the customer the link as a WhatsApp template message.
 * The message goes to `phone` when given, otherwise to the number on the proposal (the lead's). A
 * different number only changes where THIS message goes: the lead and the proposal keep their own.
 * If WhatsApp is not set up the proposal is still frozen and the caller gets the manual link.
 */
export class SendProposalWhatsappUseCase {
  constructor(
    private readonly send: SendProposalUseCase,
    private readonly proposals: ProposalRepositoryPort,
    private readonly messenger: ProposalMessengerPort,
    private readonly settings: ProposalSettingsPort,
    private readonly views: ProposalViewBuilder,
    private readonly links: ProposalLinks,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    actor: ActorRef,
    id: string,
    input: SendProposalWhatsappBodyDto,
  ): Promise<WhatsappSendResult> {
    const frozen = await this.send.execute(actor, id);
    const proposal = frozen.view.proposal;
    const to = input.phone ?? proposal.customer.phone;

    if (input.requestId) {
      const priorSend = proposal.whatsappSends.find((w) => w.requestId === input.requestId);
      if (priorSend) {
        return { ...frozen, sentTo: priorSend.to, delivery: 'sent' };
      }
    }

    if (!this.messenger.configured) {
      return { ...frozen, sentTo: to, delivery: 'not_configured' };
    }

    if (input.attachPdf && proposal.items.length === 0) {
      throw AppError.badRequest('Only a quotation built from items has a PDF to attach.');
    }
    // The PDF goes out with the server's own PDF template; a client-chosen document template (older
    // callers) still works.
    const serverPdf = input.attachPdf && !input.template;
    if (serverPdf && !this.messenger.pdfConfigured) {
      throw AppError.badRequest('Sending the quotation as a PDF is not set up.');
    }
    const company = await this.settings.company();
    const webpCover =
      proposal.kind === 'BROCHURE' &&
      input.template?.headerMediaLink &&
      proposal.files.find((file) => file.kind === 'IMAGE')?.format === 'webp';
    const headerMediaLink = input.attachPdf
      ? this.links.pdfUrl(proposal.token)
      : webpCover
        ? this.links.publicUrl(proposal.token) + '/cover.jpg'
        : input.template?.headerMediaLink;
    const { messageId } = await this.messenger.sendLink({
      to,
      firstName: proposal.customer.name.split(/\s+/)[0] ?? proposal.customer.name,
      number: proposal.number,
      companyName: company.name,
      token: proposal.token,
      ...(serverPdf && headerMediaLink ? { pdf: { headerMediaLink } } : {}),
      ...(input.template
        ? {
            template: {
              id: input.template.id,
              variables: input.template.variables,
              ...(headerMediaLink ? { headerMediaLink } : {}),
            },
          }
        : {}),
      // One confirm click = one message: a double click or a retry with the same id sends once.
      ...(input.requestId ? { idempotencyKey: `proposal-${proposal.id}-${input.requestId}` } : {}),
    });

    try {
      const updated = await this.proposals.recordWhatsappSend(proposal.id, {
        to,
        at: this.now(),
        byId: actor.id,
        messageId,
        requestId: input.requestId ?? null,
      });
      const [view] = await this.views.build([updated ?? proposal]);
      return { ...frozen, view: view!, sentTo: to, delivery: 'sent' };
    } catch (err) {
      throw AppError.uncertain(
        'Proposal WhatsApp message was dispatched, but recording the send status failed. Reconcile before retrying.',
        { proposalId: proposal.id, messageId, requestId: input.requestId },
        err,
      );
    }
  }
}

/** The configured proposal templates (wording and picture), so staff preview what the customer gets. */
export class GetProposalWhatsappTemplatesUseCase {
  constructor(
    private readonly messenger: ProposalMessengerPort,
    private readonly settings: ProposalSettingsPort,
  ) {}

  async execute() {
    const [templates, company] = await Promise.all([
      this.messenger.describeTemplates(),
      this.settings.company(),
    ]);
    return { ...templates, companyName: company.name };
  }
}
