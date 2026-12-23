import type { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import type { ReportMessenger } from '../domain/ports.js';

export class WaAgentReportMessenger implements ReportMessenger {
  readonly configured = true;

  constructor(
    private readonly client: WaAgentClient,
    private readonly templateId: string,
  ) {}

  async send(input: { to: string; variables: string[]; idempotencyKey?: string }) {
    const sent = await this.client.sendTemplate({
      to: input.to,
      template: { id: this.templateId },
      variables: Object.fromEntries(input.variables.map((v, i) => [`body.${i + 1}`, v])),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    return { messageId: sent.messageId ?? sent.wamid };
  }
}

export class UnconfiguredReportMessenger implements ReportMessenger {
  readonly configured = false;
  async send(): Promise<never> {
    throw new Error('WhatsApp is not set up for the daily report');
  }
}
