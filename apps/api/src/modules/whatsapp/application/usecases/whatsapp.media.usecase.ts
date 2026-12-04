import { AppError } from '@/shared/errors/AppError.js';
import type { WaAgentMedia } from '@/shared/whatsapp/waAgentClient.js';
import type {
  WhatsappMessengerPort,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';
import type { WhatsappAccess, WhatsappActor } from '../services/whatsappAccess.js';

/** Streams a customer's attachment, only to staff who may read that conversation. */
export class GetWhatsappMediaUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly messenger: WhatsappMessengerPort,
  ) {}

  async execute(actor: WhatsappActor, input: { messageId: string }): Promise<WaAgentMedia> {
    if (!this.messenger.configured) {
      throw AppError.unavailable('WhatsApp messaging is not configured on the server.');
    }
    const message = await this.repo.findMessageById(input.messageId);
    if (!message || !message.mediaMeta) throw AppError.notFound('Attachment not found.');
    // Same 404-not-403 rule as reading the thread, so ids cannot be probed.
    await this.access.loadAuthorizedConversation(actor, message.conversationId);
    return this.messenger.fetchMedia(message.mediaMeta.id);
  }
}
