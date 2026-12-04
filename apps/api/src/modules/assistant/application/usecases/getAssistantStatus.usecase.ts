import type { AssistantQuickPromptDto, AssistantStatusDto, RoleName } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { can } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { LlmPort } from '../../domain/llm.port.js';

const STARTER_PROMPTS: AssistantQuickPromptDto[] = [
  {
    id: 'today-briefing',
    label: "Today's summary",
    prompt: 'What needs attention today across leads, WhatsApp, complaints, and attendance?',
    section: 'dashboard',
  },
  {
    id: 'whatsapp-triage',
    label: 'Waiting WhatsApp chats',
    prompt:
      "Check yesterday's WhatsApp messages, update matching leads, add follow-ups, and reply to waiting customers.",
    section: 'whatsapp',
  },
  {
    id: 'deals-at-risk',
    label: 'Stuck leads and quotes',
    prompt: 'Which leads are stuck or have sent proposals with no reply?',
    section: 'leads',
  },
  {
    id: 'overdue-delivery',
    label: 'Overdue work',
    prompt: 'Show overdue complaints and overdue project to-dos.',
    section: 'complaints',
  },
  {
    id: 'low-stock',
    label: 'Low stock',
    prompt: 'Which items are low or out of stock?',
    section: 'stocks',
  },
  {
    id: 'attendance-today',
    label: 'Attendance and leave',
    prompt: 'Who is in today, who is absent, and what leave is waiting?',
    section: 'attendance',
  },
];

export class GetAssistantStatusUseCase {
  constructor(
    private readonly settings: SettingsPublicContract,
    private readonly llm: LlmPort,
    private readonly isPilotAdminOnly: () => boolean = () => false,
  ) {}

  async execute(actor: { id: string; role: RoleName }): Promise<AssistantStatusDto> {
    if (actor.role === 'CUSTOMER') {
      throw AppError.forbidden('Vaastu Agent is available to staff only.');
    }
    if (this.isPilotAdminOnly() && actor.role !== 'ADMIN') {
      throw AppError.forbidden('Vaastu Agent pilot is currently restricted to Admins.');
    }
    const [enabled, requireWhatsappApproval] = await Promise.all([
      this.settings.get('ai.enabled'),
      this.settings.get('ai.requireWhatsappApproval'),
    ]);

    const quickPrompts = STARTER_PROMPTS.filter(
      (p) => !p.section || can(actor.role, p.section, 'VIEW'),
    );

    return {
      enabled,
      configured: this.llm.isConfigured(),
      pilotAdminOnly: this.isPilotAdminOnly(),
      requireWhatsappApproval,
      quickPrompts,
    };
  }
}
