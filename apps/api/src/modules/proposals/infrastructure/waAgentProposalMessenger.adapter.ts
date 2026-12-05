import type { TemplateRef, WaAgentClient, WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';
import { logger } from '@/shared/logging/logger.js';
import type { ProposalMessengerPort } from '../domain/proposalMessenger.port.js';

/**
 * The approved `proposal_share` template: body.1 first name, body.2 proposal number, body.3 company
 * name, and the URL button's variable (`button.0.1`) is the proposal token, which the template
 * appends to `<domain>/p/`. The token is percent-encoded because WhatsApp appends it, not substitutes it.
 */
const DESCRIBE_TTL_MS = 5 * 60_000;

export class WaAgentProposalMessenger implements ProposalMessengerPort {
  readonly configured = true;
  readonly pdfConfigured: boolean;
  private cache: { at: number; list: WaAgentTemplate[] } | null = null;

  constructor(
    private readonly client: WaAgentClient,
    private readonly template: TemplateRef,
    private readonly pdfTemplateId: string | null = null,
    private readonly now: () => number = Date.now,
  ) {
    this.pdfConfigured = pdfTemplateId !== null;
  }

  /**
   * The template may use fewer slots than the usual three (e.g. the company name written into the
   * wording): WA AGENT refuses values for slots a template does not declare, so send only declared
   * ones. If the template cannot be looked up, send them all as before.
   */
  private async onlyDeclared(
    templateId: string | null,
    all: Record<string, string>,
  ): Promise<Record<string, string>> {
    const { link, pdf } = await this.describeTemplates();
    const tpl = [link, pdf].find((t) => t && templateId && t.id === templateId);
    if (!tpl || tpl.variables.length === 0) return all;
    const declared = new Set(tpl.variables.map((v) => v.id));
    return Object.fromEntries(Object.entries(all).filter(([k]) => declared.has(k)));
  }

  async describeTemplates(): Promise<{ link: WaAgentTemplate | null; pdf: WaAgentTemplate | null }> {
    try {
      if (!this.cache || this.now() - this.cache.at > DESCRIBE_TTL_MS) {
        this.cache = { at: this.now(), list: await this.client.listTemplates() };
      }
    } catch (err) {
      logger.warn({ err }, 'Proposal templates could not be loaded for the preview');
      return { link: null, pdf: null };
    }
    const list = this.cache.list;
    const approved = (t: WaAgentTemplate | undefined) =>
      t && t.status.toUpperCase() === 'APPROVED' ? t : null;
    const link = approved(
      list.find((t) =>
        'id' in this.template
          ? t.id === this.template.id
          : t.name === this.template.name && t.language === this.template.language,
      ),
    );
    const pdf = this.pdfTemplateId ? approved(list.find((t) => t.id === this.pdfTemplateId)) : null;
    return { link, pdf };
  }

  async sendLink(input: {
    to: string;
    firstName: string;
    number: string;
    companyName: string;
    token: string;
    idempotencyKey?: string;
    template?: { id: string; variables: Record<string, string>; headerMediaLink?: string };
    pdf?: { headerMediaLink: string };
  }): Promise<{ messageId: string | null }> {
    if (input.pdf) {
      if (!this.pdfTemplateId) throw new Error('No quotation PDF template is configured');
      const sent = await this.client.sendTemplate({
        to: input.to,
        template: { id: this.pdfTemplateId },
        variables: await this.onlyDeclared(this.pdfTemplateId, {
          'body.1': input.firstName,
          'body.2': input.number,
          'body.3': input.companyName,
        }),
        headerMediaLink: input.pdf.headerMediaLink,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      });
      return { messageId: sent.messageId ?? sent.wamid };
    }
    const chosen = input.template;
    const variables = chosen
      ? brochureVariables(chosen.variables, input.firstName, input.token)
      : await this.onlyDeclared('id' in this.template ? this.template.id : null, {
          'body.1': input.firstName,
          'body.2': input.number,
          'body.3': input.companyName,
          'button.0.1': encodeURIComponent(input.token),
        });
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
  readonly pdfConfigured = false;
  async describeTemplates(): Promise<{ link: null; pdf: null }> {
    return { link: null, pdf: null };
  }
  async sendLink(): Promise<{ messageId: string | null }> {
    return { messageId: null };
  }
}
