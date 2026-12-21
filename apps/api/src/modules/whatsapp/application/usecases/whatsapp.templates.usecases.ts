import type { WhatsappTemplateDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { formatRecipientE164, type WaAgentMedia, type WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';
import type {
  WhatsappMessengerPort,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';
import type { WhatsappEventPublisher } from '../services/whatsappEvents.js';
import type { WhatsappAccess, WhatsappActor } from '../services/whatsappAccess.js';
import type { WhatsappConversation } from '../../domain/conversation.entity.js';
import { runOutbound, type SendWhatsappMessageOutcome } from './outbound.flow.js';
import type { ScopedWhatsappConversation } from './whatsapp.usecases.js';

const E164_RE = /^\+[1-9]\d{6,14}$/;

/** A template the inbox may send: approved, and never an AUTHENTICATION (one-time-code) template. */
function isInboxSendable(t: WaAgentTemplate): boolean {
  return t.status.toUpperCase() === 'APPROVED' && t.category.toUpperCase() !== 'AUTHENTICATION';
}

export function toTemplateDto(t: WaAgentTemplate): WhatsappTemplateDto {
  return {
    id: t.id,
    name: t.name,
    language: t.language,
    category: t.category,
    status: t.status,
    bodyText: t.bodyText,
    headerText: t.headerText,
    footerText: t.footerText,
    variables: t.variables,
    buttons: t.buttons,
    headerMedia: t.headerMedia,
  };
}

/** Fills `{{1}}` / `{{first_name}}` in the template body, for the chat bubble only. */
export function renderTemplateText(t: WaAgentTemplate, variables: Record<string, string>): string {
  // WA AGENT does not return a template's wording, so show the values that were filled in.
  if (!t.bodyText) {
    const filled = t.variables
      .filter((v) => v.component === 'body')
      .map((v) => variables[v.id]?.trim())
      .filter(Boolean);
    return filled.length > 0 ? `${t.name}: ${filled.join(' · ')}` : `Template: ${t.name}`;
  }
  return t.bodyText.replace(/\{\{\s*([\w]+)\s*\}\}/g, (whole, token: string) => {
    return variables[`body.${token}`] ?? whole;
  });
}

/** Meta appends a URL-button value to the approved URL, so it must arrive percent-encoded. */
function encodeButtonValues(variables: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(variables)) {
    out[k] = k.startsWith('button.') ? encodeURIComponent(v) : v;
  }
  return out;
}

export class ListWhatsappTemplatesUseCase {
  constructor(private readonly messenger: WhatsappMessengerPort) {}

  async execute(): Promise<WhatsappTemplateDto[]> {
    if (!this.messenger.configured) {
      throw AppError.unavailable('WhatsApp messaging is not configured on the server.');
    }
    const all = await this.messenger.listTemplates();
    return all.filter(isInboxSendable).map(toTemplateDto);
  }
}

/** The stored header image of an approved template, streamed so the API key stays on the server. */
export class GetWhatsappTemplateHeaderUseCase {
  constructor(private readonly messenger: WhatsappMessengerPort) {}

  async execute(templateId: string): Promise<WaAgentMedia> {
    if (!this.messenger.configured) {
      throw AppError.unavailable('WhatsApp messaging is not configured on the server.');
    }
    return this.messenger.fetchTemplateHeader(templateId);
  }
}

interface TemplateInput {
  templateId: string;
  variables: Record<string, string>;
  headerMediaLink?: string | undefined;
  clientRequestId: string;
}

async function sendTemplateTo(
  deps: {
    repo: WhatsappRepositoryPort;
    messenger: WhatsappMessengerPort;
    events?: WhatsappEventPublisher | undefined;
    appEvents?: EventBus | undefined;
    now: () => Date;
  },
  actor: WhatsappActor,
  conversation: WhatsappConversation,
  input: TemplateInput,
): Promise<SendWhatsappMessageOutcome> {
  if (!conversation.customerPhone) {
    throw AppError.conflict(
      'This customer has not shared a phone number, so a template cannot be sent.',
      { code: 'NO_PHONE' },
    );
  }

  const templates = await deps.messenger.listTemplates();
  const template = templates.find((t) => t.id === input.templateId);
  if (!template || !isInboxSendable(template)) {
    throw AppError.badRequest('That template is not available to send.', {
      code: 'TEMPLATE_NOT_SENDABLE',
    });
  }

  const missing = template.variables
    .map((v) => v.id)
    .filter((id) => !(input.variables[id] ?? '').trim());
  if (missing.length > 0) {
    throw AppError.badRequest(`Fill in every template field: ${missing.join(', ')}.`, {
      code: 'MESSAGE_VARIABLES_INCOMPLETE',
      missing,
    });
  }

  if (template.headerMedia) {
    if (!template.headerMedia.hasStoredFile && !input.headerMediaLink) {
      throw AppError.badRequest('This template needs a public https link for its header file.', {
        code: 'HEADER_MEDIA_REQUIRED',
      });
    }
  } else if (input.headerMediaLink) {
    throw AppError.badRequest('This template has no image, video or document header.', {
      code: 'HEADER_MEDIA_NOT_APPLICABLE',
    });
  }

  // Only slots the template declares are forwarded.
  const allowed = new Set(template.variables.map((v) => v.id));
  const filtered: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.variables)) {
    if (allowed.has(k)) filtered[k] = v;
  }

  const idempotencyKey = `crm-wa-tpl:${conversation.id}:${input.clientRequestId}`.slice(0, 255);
  return runOutbound(
    {
      repo: deps.repo,
      messenger: deps.messenger,
      events: deps.events,
      appEvents: deps.appEvents,
    },
    { conversation, senderUserId: actor.id },
    {
      conversationId: conversation.id,
      businessPhoneNumberId: conversation.businessPhoneNumberId,
      senderUserId: actor.id,
      clientRequestId: input.clientRequestId,
      text: renderTemplateText(template, filtered),
      templateName: template.name,
      timestamp: deps.now(),
    },
    () =>
      deps.messenger.sendTemplate({
        to: conversation.customerPhone as string,
        templateId: template.id,
        variables: encodeButtonValues(filtered),
        headerMediaLink: input.headerMediaLink,
        idempotencyKey,
      }),
  );
}

abstract class TemplateSenderBase {
  constructor(
    protected readonly repo: WhatsappRepositoryPort,
    protected readonly access: WhatsappAccess,
    protected readonly messenger: WhatsappMessengerPort,
    protected readonly isOutboundEnabled: () => boolean,
    protected readonly now: () => Date,
    protected readonly events?: WhatsappEventPublisher,
    protected readonly appEvents?: EventBus,
  ) {}

  protected guard(): void {
    if (!this.isOutboundEnabled()) {
      throw AppError.unavailable('Outbound WhatsApp replies are temporarily paused.');
    }
    if (!this.messenger.configured) {
      throw AppError.unavailable('WhatsApp messaging is not configured on the server.');
    }
  }

  protected send(
    actor: WhatsappActor,
    conversation: WhatsappConversation,
    input: TemplateInput,
  ): Promise<SendWhatsappMessageOutcome> {
    return sendTemplateTo(
      {
        repo: this.repo,
        messenger: this.messenger,
        events: this.events,
        appEvents: this.appEvents,
        now: this.now,
      },
      actor,
      conversation,
      input,
    );
  }
}

/** Sends an approved template into an existing conversation (also works after the 24h window). */
export class SendWhatsappTemplateUseCase extends TemplateSenderBase {
  async execute(
    actor: WhatsappActor,
    input: TemplateInput & { conversationId: string },
  ): Promise<SendWhatsappMessageOutcome> {
    this.guard();
    const { conversation } = await this.access.loadAuthorizedConversation(
      actor,
      input.conversationId,
    );
    return this.send(actor, conversation, input);
  }
}

/** Starts (or continues) a conversation with any number by sending an approved template. */
export class StartWhatsappConversationUseCase extends TemplateSenderBase {
  constructor(
    repo: WhatsappRepositoryPort,
    access: WhatsappAccess,
    messenger: WhatsappMessengerPort,
    private readonly businessPhoneNumberId: string,
    isOutboundEnabled: () => boolean = () => true,
    now: () => Date = () => new Date(),
    events?: WhatsappEventPublisher,
    appEvents?: EventBus,
  ) {
    super(repo, access, messenger, isOutboundEnabled, now, events, appEvents);
  }

  async execute(
    actor: WhatsappActor,
    input: TemplateInput & { phone: string; name?: string | undefined },
  ): Promise<{ conversation: ScopedWhatsappConversation; result: SendWhatsappMessageOutcome }> {
    this.guard();

    let phone: string;
    try {
      phone = formatRecipientE164(input.phone);
    } catch {
      phone = '';
    }
    if (!E164_RE.test(phone)) {
      throw AppError.badRequest(
        'Enter a valid phone number, including the country code for numbers outside India, Bhutan and Nepal.',
        { code: 'INVALID_PHONE' },
      );
    }

    const matches = await this.access.resolveMatchesForAddresses([phone]);
    const match = matches.get(phone) ?? {
      contactMatchStatus: 'UNMATCHED' as const,
      leadId: null,
      assignedToId: null,
      crmName: null,
    };
    // Same rule as reading a thread: staff may only message their own leads; Admin may message anyone.
    const allowed = await this.access.authorize(actor, match);
    if (!allowed) {
      throw AppError.notFound('No lead with that number is assigned to you.');
    }

    const conversation = await this.repo.findOrCreateConversation({
      businessPhoneNumberId: this.businessPhoneNumberId,
      customerAddress: phone,
      customerPhone: phone,
      customerName: input.name?.trim() || match.crmName,
    });

    const result = await this.send(actor, conversation, input);
    const fresh = (await this.repo.findConversationById(conversation.id)) ?? conversation;
    this.events?.publish({ type: 'conversation.updated', conversationId: conversation.id });
    return {
      conversation: { conversation: fresh, unreadCount: 0, match: allowed },
      result,
    };
  }
}
