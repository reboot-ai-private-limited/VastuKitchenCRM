import type { WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';

/** Sends the proposal link to the customer as a WhatsApp message. */
export interface ProposalMessengerPort {
  /** False when sending from here is not set up: the caller falls back to a manual wa.me link. */
  readonly configured: boolean;
  /** True when a quotation-PDF template is configured, so a PDF can be attached. */
  readonly pdfConfigured: boolean;
  /** `to` is the 10-digit number. Same `idempotencyKey` = one message, however many tries. */
  sendLink(input: {
    to: string;
    firstName: string;
    number: string;
    companyName: string;
    token: string;
    idempotencyKey?: string;
    /** A chosen approved template (e.g. a brochure) instead of the default `proposal_share`. */
    template?: { id: string; variables: Record<string, string>; headerMediaLink?: string };
    /** Send the configured PDF template with this public link as its document header. */
    pdf?: { headerMediaLink: string };
  }): Promise<{ messageId: string | null }>;
  /** The configured templates with their wording, for the preview. Never throws: `null` = unknown. */
  describeTemplates(): Promise<{ link: WaAgentTemplate | null; pdf: WaAgentTemplate | null }>;
}
