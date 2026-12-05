import type {
  ListWhatsappConversationsQueryDto,
  ListWhatsappMessagesQueryDto,
  MarkWhatsappReadResultDto,
  RoleName,
  SendWhatsappMessageBodyDto,
  SendWhatsappMessageResultDto,
  SendWhatsappTemplateBodyDto,
  StartWhatsappConversationBodyDto,
  StartWhatsappConversationResultDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
  WhatsappTemplateDto,
} from '@vastu/contracts';

export interface WhatsappPublicActor {
  id: string;
  role: RoleName;
  isLead: boolean;
}

/** Public contract for the WhatsApp inbox module. */
export interface WhatsappContract {
  showTyping?(businessPhoneNumberId: string, wamid: string): Promise<void>;
  listAccessibleConversationIds(actor: WhatsappPublicActor): Promise<string[] | 'ALL'>;
  listConversations(
    actor: WhatsappPublicActor,
    query: ListWhatsappConversationsQueryDto,
  ): Promise<{ items: WhatsappConversationDto[]; total: number }>;
  getMessages(
    actor: WhatsappPublicActor,
    conversationId: string,
    query: ListWhatsappMessagesQueryDto,
  ): Promise<{ items: WhatsappMessageDto[]; total: number }>;
  findByPhone(
    actor: WhatsappPublicActor,
    phone: string,
  ): Promise<WhatsappConversationDto | null>;
  listTemplates(): Promise<WhatsappTemplateDto[]>;
  markRead(
    actor: WhatsappPublicActor,
    conversationId: string,
    lastReadMessageId?: string,
  ): Promise<MarkWhatsappReadResultDto>;
  resolveConversation(
    actor: WhatsappPublicActor,
    conversationId: string,
    resolved: boolean,
  ): Promise<{ status: 'OPEN' | 'RESOLVED' }>;
  sendReply(
    actor: WhatsappPublicActor,
    conversationId: string,
    body: SendWhatsappMessageBodyDto,
  ): Promise<SendWhatsappMessageResultDto>;
  sendTemplate(
    actor: WhatsappPublicActor,
    conversationId: string,
    body: SendWhatsappTemplateBodyDto,
  ): Promise<SendWhatsappMessageResultDto>;
  startConversation(
    actor: WhatsappPublicActor,
    body: StartWhatsappConversationBodyDto,
  ): Promise<StartWhatsappConversationResultDto>;
}
