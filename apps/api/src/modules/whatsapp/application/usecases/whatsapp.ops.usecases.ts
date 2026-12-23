import { normalizePhoneInput, toE164Phone } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { WhatsappRepositoryPort } from '../../domain/whatsapp.repository.port.js';
import type { WhatsappEventPublisher } from '../services/whatsappEvents.js';
import { recipientPhone } from '../services/recipientPhone.js';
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

/**
 * The chat room for a number, made if there is none yet. Nothing is sent: a room with no message
 * stays out of the inbox list until something is.
 */
export class OpenWhatsappConversationUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly businessPhoneNumberId: string,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: { phone: string; name?: string | undefined },
  ): Promise<ScopedWhatsappConversation> {
    const phone = recipientPhone(input.phone);
    const match = (await this.access.resolveMatchesForAddresses([phone])).get(phone) ?? {
      contactMatchStatus: 'UNMATCHED' as const,
      leadId: null,
      assignedToId: null,
      crmName: null,
    };
    const allowed = await this.access.authorize(actor, match);
    if (!allowed) {
      throw AppError.notFound(
        match.contactMatchStatus === 'AMBIGUOUS'
          ? 'This number is on more than one lead. Ask an Admin to open the chat.'
          : match.ownerName
            ? `This chat belongs to ${match.ownerName}.`
            : 'No lead with that number is assigned to you.',
      );
    }
    // The chat under today's business number, else any the inbox already shows for this number.
    const current = await this.repo.findConversationByAddress({
      businessPhoneNumberId: this.businessPhoneNumberId,
      customerAddress: phone,
    });
    const conversation =
      (current?.lastMessageAt ? current : await this.repo.findLatestConversationByAddress(phone)) ??
      (await this.repo.findOrCreateConversation({
        businessPhoneNumberId: this.businessPhoneNumberId,
        customerAddress: phone,
        customerPhone: phone,
        customerName: input.name?.trim() || match.crmName,
      }));
    const unread = await this.repo.countUnreadByConversation(actor.id, [conversation.id]);
    return { conversation, unreadCount: unread.get(conversation.id) ?? 0, match: allowed };
  }
}

/** One chat by id, so a chat room can load without the inbox list. */
export class GetWhatsappConversationUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: { conversationId: string },
  ): Promise<ScopedWhatsappConversation> {
    const { conversation, match } = await this.access.loadAuthorizedConversation(
      actor,
      input.conversationId,
    );
    const unread = await this.repo.countUnreadByConversation(actor.id, [conversation.id]);
    return { conversation, unreadCount: unread.get(conversation.id) ?? 0, match };
  }
}
