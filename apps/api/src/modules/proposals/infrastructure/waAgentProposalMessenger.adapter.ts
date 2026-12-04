import type { TemplateRef, WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import type { ProposalMessengerPort } from '../domain/proposalMessenger.port.js';

/**
 * The approved `proposal_share` template: body.1 first name, body.2 proposal number, body.3 company
 * name, and the URL button's variable (`button.0.1`) is the proposal token, which the template
 * appends to `<domain>/p/`. The token is percent-encoded because WhatsApp appends it, not substitutes it.
 */
export class WaAgentProposalMessenger implements ProposalMessengerPort {
  readonly configured = true;
  constructor(
    private readonly client: WaAgentClient,
    private readonly template: TemplateRef,
  ) {}

  async sendLink(input: {
    to: string;
    firstName: string;
    number: string;
    companyName: string;
    token: string;
    idempotencyKey?: string;
    template?: { id: string; variables: Record<string, string>; headerMediaLink?: string };
  }): Promise<{ messageId: string | null }> {
    const chosen = input.template;
    const variables = chosen
      ? brochureVariables(chosen.variables, input.firstName, input.token)
      : {
          'body.1': input.firstName,
          'body.2': input.number,
          'body.3': input.companyName,
          'button.0.1': encodeURIComponent(input.token),
        };
    const sent = await this.client.sendTemplate({
      to: input.to,
      template: chosen ? { id: chosen.id } : this.template,
      variables,
      ...(chosen?.headerMediaLink ? { headerMediaLink: chosen.headerMediaLink } : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
    return { messageId: sent.messageId ?? sent.wamid };
  }
}

/**
 * Variables for a chosen template: what staff typed, `body.1` defaulting to the customer's first
 * name, and every URL-button slot the caller listed set to the proposal link code (Meta appends it to the approved
 * URL, so it is percent-encoded).
 */
export function brochureVariables(
  typed: Record<string, string>,
  firstName: string,
  token: string,
): Record<string, string> {
  const out: Record<string, string> = { ...typed };
  if (!out['body.1']?.trim()) out['body.1'] = firstName;
  for (const key of Object.keys(out)) {
    if (key.startsWith('button.')) out[key] = encodeURIComponent(token);
  }
  return out;
}

/** Used when WA AGENT is not configured: says so, and the UI offers the manual link instead. */
export class UnconfiguredProposalMessenger implements ProposalMessengerPort {
  readonly configured = false;
  async sendLink(): Promise<{ messageId: string | null }> {
    return { messageId: null };
  }
}
