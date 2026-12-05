import type {
  WaAgentClient,
  WaAgentMedia,
  WaAgentTemplate,
} from '@/shared/whatsapp/waAgentClient.js';
import type { WhatsappMessengerPort } from '../domain/whatsapp.repository.port.js';

export class WaAgentInboxMessenger implements WhatsappMessengerPort {
  readonly configured = true;
  constructor(private readonly client: WaAgentClient) {}

  async sendText(input: {
    to: string;
    body: string;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }> {
    return this.client.sendText(input);
  }

  listTemplates(): Promise<WaAgentTemplate[]> {
    return this.client.listTemplates({ status: 'APPROVED' });
  }

  sendTemplate(input: {
    to: string;
    templateId: string;
    variables: Record<string, string>;
    headerMediaLink?: string | undefined;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }> {
    return this.client.sendTemplate({
      to: input.to,
      template: { id: input.templateId },
      variables: input.variables,
      idempotencyKey: input.idempotencyKey,
      ...(input.headerMediaLink ? { headerMediaLink: input.headerMediaLink } : {}),
    });
  }

  fetchMedia(mediaId: string): Promise<WaAgentMedia> {
    return this.client.fetchMedia(mediaId);
  }

  fetchTemplateHeader(templateId: string): Promise<WaAgentMedia> {
    return this.client.fetchTemplateHeader(templateId);
  }

  async getMessage(id: string): Promise<{
    id: string | null;
    message_id: string;
    status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  }> {
    const res = await this.client.getMessage(id);
    return { id: res.id, message_id: res.message_id, status: res.status };
  }
}

export class UnconfiguredInboxMessenger implements WhatsappMessengerPort {
  readonly configured = false;

  async sendText(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }

  async getMessage(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }

  async listTemplates(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }

  async sendTemplate(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }

  async fetchMedia(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }

  async fetchTemplateHeader(): Promise<never> {
    throw new Error('WhatsApp messenger is not configured');
  }
}
