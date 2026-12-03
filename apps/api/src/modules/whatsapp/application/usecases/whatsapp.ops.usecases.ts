import { normalizePhoneInput, toE164Phone } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { WhatsappRepositoryPort } from '../../domain/whatsapp.repository.port.js';
import type { WhatsappEventPublisher } from '../services/whatsappEvents.js';
import type { WhatsappAccess, WhatsappActor } from '../services/whatsappAccess.js';
import type { ScopedWhatsappConversation } from './whatsapp.usecases.js';

/** Resolve / reopen a conversation (a new customer message reopens it automatically). */
export class ResolveWhatsappConversationUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly events?: WhatsappEventPublisher,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: { conversationId: string; resolved: boolean },
  ): Promise<{ status: 'OPEN' | 'RESOLVED' }> {
    await this.access.loadAuthorizedConversation(actor, input.conversationId);
    const status = input.resolved ? 'RESOLVED' : 'OPEN';
    await this.repo.setConversationStatus(input.conversationId, status);
    this.events?.publish({ type: 'conversation.updated', conversationId: input.conversationId });
    return { status };
  }
}

/** The conversation for a phone number, or `null` — never an error, so a lead page can ask freely. */
export class FindWhatsappConversationByPhoneUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly businessPhoneNumberId: string,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: { phone: string },
  ): Promise<ScopedWhatsappConversation | null> {
    const normalized = normalizePhoneInput(input.phone);
    if (!normalized) return null;
    const address = toE164Phone(normalized);
    const conversation = await this.repo.findConversationByAddress({
      businessPhoneNumberId: this.businessPhoneNumberId,
      customerAddress: address,
    });
    if (!conversation) return null;
    try {
      const { match } = await this.access.loadAuthorizedConversation(actor, conversation.id);
      const unread = await this.repo.countUnreadByConversation(actor.id, [conversation.id]);
      return { conversation, unreadCount: unread.get(conversation.id) ?? 0, match };
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 404) return null;
      throw err;
    }
  }
}
