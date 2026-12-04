import type { AiActor } from './assistant.entities.js';

export interface AssistantAccessGuardPort {
  /**
   * Verifies `ai.enabled`, pilot flag, and live account state (`active`, current `role`, `isLead`)
   * before running an assistant turn or executing an approved write.
   */
  verifyExecutionActor(actor: AiActor): Promise<AiActor>;
  /**
   * Verifies live staff account state (`active`, non-customer) even when `ai.enabled` is toggled off
   * (e.g. rejecting/cancelling a pending approval).
   */
  verifyAccountActor(actor: AiActor): Promise<AiActor>;
}
