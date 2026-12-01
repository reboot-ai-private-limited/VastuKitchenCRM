import type { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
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
}
