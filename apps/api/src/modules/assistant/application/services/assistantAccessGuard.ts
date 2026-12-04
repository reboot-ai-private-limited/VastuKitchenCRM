import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AssistantAccessGuardPort } from '../../domain/accessGuard.port.js';
import type { AiActor } from '../../domain/assistant.entities.js';

export class LiveAssistantAccessGuard implements AssistantAccessGuardPort {
  constructor(
    private readonly settings: SettingsPublicContract,
    private readonly identity?: Pick<IdentityPublicContract, 'getUserSummaries'>,
    private readonly isPilotAdminOnly: () => boolean = () => false,
  ) {}

  async verifyAccountActor(actor: AiActor): Promise<AiActor> {
    let liveActor: AiActor = actor;
    if (this.identity) {
      const [user] = await this.identity.getUserSummaries([actor.id]);
      if (!user || !user.active) {
        throw AppError.forbidden('Your staff account is inactive or no longer exists.');
      }
      liveActor = { id: user.id, role: user.role, isLead: user.isLead };
    }
    if (liveActor.role === 'CUSTOMER') {
      throw AppError.forbidden('Vaastu Agent is available to staff accounts only.');
    }
    if (this.isPilotAdminOnly() && liveActor.role !== 'ADMIN') {
      throw AppError.forbidden('Vaastu Agent is currently restricted to pilot admins.');
    }
    return liveActor;
  }

  async verifyExecutionActor(actor: AiActor): Promise<AiActor> {
    const liveActor = await this.verifyAccountActor(actor);
    const enabled = await this.settings.get('ai.enabled');
    if (!enabled) {
      throw AppError.unavailable('Vaastu Agent is currently disabled in settings.');
    }
    return liveActor;
  }
}
