import { createHash } from 'node:crypto';
import type { AssistantPendingApprovalDto } from '@vastu/contracts';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import type { WhatsappInboundTextReceivedEvent } from '@/shared/events/appEvents.js';
import { logger } from '@/shared/logging/logger.js';
import type { AiActor, AiConversation } from '../domain/assistant.entities.js';
import type { AssistantRepositoryPort } from '../domain/assistant.repository.port.js';
import type {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from './approvals.usecases.js';
import type { RunAssistantTurnUseCase } from './orchestrator.usecase.js';
import { getAssistantTurnErrorMessage } from './turnError.js';

const WHATSAPP_THREAD_TITLE = 'WhatsApp Agent';
export const MAX_WHATSAPP_CHARS = 3900;
const TRUNCATED_SUFFIX = '\n…(truncated)';

function clampWhatsappReply(text: string, maxChars = MAX_WHATSAPP_CHARS): string {
  if (text.length <= maxChars) return text;
  const budget = Math.max(0, maxChars - TRUNCATED_SUFFIX.length);
  return `${text.slice(0, budget).trimEnd()}${TRUNCATED_SUFFIX}`;
}

function clientReqId(messageId: string): string {
  const raw = `wa_agent_${messageId}`;
  return raw.length >= 8 ? raw.slice(0, 128) : raw.padEnd(8, '0');
}

function approvalCodeForRun(runId: string, approvalIds: string[]): string {
  return createHash('sha256')
    .update(`${runId}:${approvalIds.join(',')}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();
}

function parseDecisionCommand(
  trimmed: string,
): { decision: 'APPROVE' | 'CANCEL'; code: string | null } | null {
  const match = trimmed.match(/^(APPROVE|YES|CANCEL|NO)(?:\s+([A-Za-z0-9_-]{2,24}))?$/i);
  if (!match) return null;
  const verb = match[1]!.toUpperCase();
  const code = match[2] ? match[2].toUpperCase() : null;
  return {
    decision: verb === 'APPROVE' || verb === 'YES' ? 'APPROVE' : 'CANCEL',
    code,
  };
}

function formatWhatsappTurnReplyWithApprovals(input: {
  bodyText: string;
  approvals: AssistantPendingApprovalDto[];
  code: string;
}): { replyText: string; fullyDisplayed: boolean } {
  if (input.approvals.length === 0) {
    return { replyText: clampWhatsappReply(input.bodyText), fullyDisplayed: true };
  }

  const approvalSection = [
    `Reply APPROVE ${input.code} (or APPROVE) to run, or CANCEL to skip:`,
    ...input.approvals.map((p, idx) => `${idx + 1}. ${p.previewSummary}`),
  ].join('\n');

  const combined = `${input.bodyText}\n\n${approvalSection}`;
  if (combined.length <= MAX_WHATSAPP_CHARS) {
    return { replyText: combined, fullyDisplayed: true };
  }

  // Try truncating ONLY the prose body while keeping 100% of the pending approval items intact.
  const separator = '\n\n';
  const availableForBody = MAX_WHATSAPP_CHARS - separator.length - approvalSection.length;
  if (availableForBody >= 60) {
    const clampedBody = clampWhatsappReply(input.bodyText, availableForBody);
    const preserved = `${clampedBody}${separator}${approvalSection}`;
    if (preserved.length <= MAX_WHATSAPP_CHARS) {
      return { replyText: preserved, fullyDisplayed: true };
    }
  }

  // Full set of pending actions cannot fit completely inside a single WhatsApp message.
  const fallbackNotice =
    `⚠ ${input.approvals.length} pending action(s) are too long to display in full here. ` +
    'Open Vaastu Agent on web to review and approve them, or reply CANCEL to skip.';
  const bodyBudget = Math.max(80, MAX_WHATSAPP_CHARS - separator.length - fallbackNotice.length);
  const clampedBody = clampWhatsappReply(input.bodyText, bodyBudget);
  return {
    replyText: `${clampedBody}${separator}${fallbackNotice}`.slice(0, MAX_WHATSAPP_CHARS),
    fullyDisplayed: false,
  };
}

export interface HandleWhatsappAdminPromptDeps {
  repo: AssistantRepositoryPort;
  identity: IdentityPublicContract;
  whatsapp: WhatsappContract;
  runTurn: RunAssistantTurnUseCase;
  confirmApproval: ConfirmPendingApprovalUseCase;
  rejectApproval: RejectPendingApprovalUseCase;
}

export class HandleWhatsappAdminPromptUseCase {
  constructor(private readonly deps: HandleWhatsappAdminPromptDeps) {}

  private async getOrCreateAdminWhatsappThread(userId: string): Promise<AiConversation> {
    const all = await this.deps.repo.listConversationsForUser(userId);
    const hit = all.find((c) => c.title === WHATSAPP_THREAD_TITLE);
    if (hit) return hit;
    return this.deps.repo.createConversation({ userId, title: WHATSAPP_THREAD_TITLE });
  }

  async execute(event: WhatsappInboundTextReceivedEvent): Promise<{ handled: boolean }> {
    const trimmed = event.text.trim();
    if (!event.customerPhone || !trimmed) {
      return { handled: false };
    }

    const admin = await this.deps.identity.findActiveAdminByPhone(event.customerPhone);
    if (!admin) {
      return { handled: false };
    }

    const actor: AiActor = { id: admin.id, role: 'ADMIN', isLead: admin.isLead };
    try {
      return await this.handleAdminPrompt(actor, event, trimmed);
    } catch (err) {
      logger.warn({ err, messageId: event.messageId }, 'WhatsApp assistant request failed');
      await this.deps.whatsapp.sendReply(actor, event.conversationId, {
        text: getAssistantTurnErrorMessage(err),
        clientRequestId: clientReqId(event.messageId),
      });
      return { handled: true };
    }
  }

  private async handleAdminPrompt(
    actor: AiActor,
    event: WhatsappInboundTextReceivedEvent,
    trimmed: string,
  ): Promise<{ handled: boolean }> {
    const thread = await this.getOrCreateAdminWhatsappThread(actor.id);
    const upper = trimmed.toUpperCase();

    if (upper === 'NEW CHAT') {
      await this.deps.repo.updateConversation(thread.id, {
        title: `${WHATSAPP_THREAD_TITLE} (${new Date().toISOString().slice(0, 10)})`,
        whatsappApprovalBinding: null,
      });
      await this.deps.repo.createConversation({ userId: actor.id, title: WHATSAPP_THREAD_TITLE });
      await this.deps.whatsapp.sendReply(actor, event.conversationId, {
        text: 'Started a new chat. How can I help?',
        clientRequestId: clientReqId(event.messageId),
      });
      return { handled: true };
    }

    const decisionCmd = parseDecisionCommand(trimmed);
    if (decisionCmd) {
      const binding = thread.whatsappApprovalBinding;

      if (!binding || binding.approvalIds.length === 0) {
        const messages = await this.deps.repo.listMessages(thread.id);
        const allIds = [...new Set(messages.flatMap((m) => m.pendingApprovalIds))];
        const unboundOpen = allIds.length
          ? (await this.deps.repo.findPendingActionsByIds(allIds)).filter(
              (p) => p.status === 'PENDING' || p.status === 'UNKNOWN',
            )
          : [];

        if (unboundOpen.length > 0) {
          if (decisionCmd.decision === 'APPROVE') {
            await this.deps.whatsapp.sendReply(actor, event.conversationId, {
              text: 'Pending action(s) in this chat were not displayed in full here. Please review and approve them in the Vaastu Agent web app, or reply CANCEL to skip.',
              clientRequestId: clientReqId(event.messageId),
            });
            return { handled: true };
          }
          let cancelled = 0;
          for (const pa of unboundOpen) {
            if (pa.status !== 'PENDING') continue;
            await this.deps.rejectApproval.execute(actor, pa.id);
            cancelled += 1;
          }
          await this.deps.whatsapp.sendReply(actor, event.conversationId, {
            text: `Cancelled ${cancelled} pending action(s).`,
            clientRequestId: clientReqId(event.messageId),
          });
          return { handled: true };
        }

        await this.deps.whatsapp.sendReply(actor, event.conversationId, {
          text: 'There are no pending actions waiting for confirmation.',
          clientRequestId: clientReqId(event.messageId),
        });
        return { handled: true };
      }

      if (decisionCmd.code && decisionCmd.code !== binding.code) {
        await this.deps.whatsapp.sendReply(actor, event.conversationId, {
          text: `Approval code ${decisionCmd.code} does not match the active set (${binding.code}). Reply APPROVE ${binding.code} to confirm or CANCEL to skip.`,
          clientRequestId: clientReqId(event.messageId),
        });
        return { handled: true };
      }

      if (decisionCmd.decision === 'APPROVE' && !binding.fullyDisplayed) {
        await this.deps.whatsapp.sendReply(actor, event.conversationId, {
          text: 'Cannot approve on WhatsApp because the full list of pending actions could not be displayed in one message. Please review and approve them in the Vaastu Agent web app, or reply CANCEL to skip.',
          clientRequestId: clientReqId(event.messageId),
        });
        return { handled: true };
      }

      const boundDocs = await this.deps.repo.findPendingActionsByIds(binding.approvalIds);
      const byId = new Map(boundDocs.map((d) => [d.id, d]));
      const orderedTargets = binding.approvalIds.flatMap((id) => {
        const hit = byId.get(id);
        return hit ? [hit] : [];
      });

      await this.deps.repo.updateConversation(thread.id, { whatsappApprovalBinding: null });

      if (decisionCmd.decision === 'APPROVE') {
        const lines: string[] = [];
        let hasUnknown = false;
        for (const pa of orderedTargets) {
          if (pa.status !== 'PENDING' && pa.status !== 'UNKNOWN') {
            lines.push(`• ${pa.previewSummary} — already ${pa.status.toLowerCase()}`);
            continue;
          }
          try {
            const res = await this.deps.confirmApproval.execute(actor, pa.id);
            const items = res.actions?.length ? res.actions : res.action ? [res.action] : [];
            for (const act of items) {
              if (act.status === 'SUCCEEDED') {
                lines.push(`✓ ${act.summary}`);
              } else if (act.status === 'UNKNOWN') {
                hasUnknown = true;
                lines.push(`? ${act.summary}`);
              } else {
                lines.push(
                  `⚠ ${act.summary}${
                    act.errorMessage && !act.summary.includes(act.errorMessage)
                      ? ` — ${act.errorMessage}`
                      : ''
                  }`,
                );
              }
            }
          } catch (err) {
            const msg = getAssistantTurnErrorMessage(err);
            lines.push(`⚠ ${pa.previewSummary} — ${msg}`);
          }
        }

        if (hasUnknown) {
          // Re-bind any remaining UNKNOWN approvals so the Admin can reconcile later if desired.
          const refreshed = await this.deps.repo.findPendingActionsByIds(binding.approvalIds);
          const stillUnknown = refreshed.filter((p) => p.status === 'UNKNOWN').map((p) => p.id);
          if (stillUnknown.length > 0) {
            await this.deps.repo.updateConversation(thread.id, {
              whatsappApprovalBinding: {
                code: binding.code,
                approvalIds: stillUnknown,
                fullyDisplayed: true,
                createdAt: new Date(),
              },
            });
          }
        }

        await this.deps.whatsapp.sendReply(actor, event.conversationId, {
          text: clampWhatsappReply(
            lines.length ? `Approval results:\n${lines.join('\n')}` : 'Approved.',
          ),
          clientRequestId: clientReqId(event.messageId),
        });
        return { handled: true };
      }

      let rejectedCount = 0;
      for (const pa of orderedTargets) {
        if (pa.status !== 'PENDING') continue;
        await this.deps.rejectApproval.execute(actor, pa.id);
        rejectedCount += 1;
      }
      await this.deps.whatsapp.sendReply(actor, event.conversationId, {
        text: `Cancelled ${rejectedCount} pending action(s).`,
        clientRequestId: clientReqId(event.messageId),
      });
      return { handled: true };
    }

    // Any new prompt supersedes previous WhatsApp approval bindings.
    if (thread.whatsappApprovalBinding) {
      await this.deps.repo.updateConversation(thread.id, { whatsappApprovalBinding: null });
    }

    const { wamid, businessPhoneNumberId } = event;
    let typingTimer: ReturnType<typeof setInterval> | undefined;
    if (wamid && businessPhoneNumberId && this.deps.whatsapp.showTyping) {
      const showTyping = () => {
        void this.deps.whatsapp.showTyping?.(businessPhoneNumberId, wamid).catch(() => {
          logger.warn('Could not send WhatsApp typing indicator');
        });
      };
      showTyping();
      typingTimer = setInterval(showTyping, 25_000);
    }

    const out = await this.deps.runTurn
      .execute({
        actor,
        conversationId: thread.id,
        content: trimmed,
        channel: 'whatsapp',
      })
      .finally(() => clearInterval(typingTimer));

    const bodyLines: string[] = [out.response.answer];

    if (out.response.actionsTaken.length > 0) {
      const actions = [...out.response.actionsTaken].sort(
        (a, b) => Number(a.riskTier === 'READ') - Number(b.riskTier === 'READ'),
      );
      bodyLines.push('', ...actions.map((a) => `✓ ${a.summary}`));
    }

    if (out.response.partialFailures.length > 0) {
      bodyLines.push(
        '',
        ...out.response.partialFailures.map((f) => {
          const prefix = f.status === 'UNKNOWN' ? '?' : '⚠';
          return `${prefix} ${f.summary}${
            f.errorMessage && !f.summary.includes(f.errorMessage) ? ` — ${f.errorMessage}` : ''
          }`;
        }),
      );
    }

    const bodyText = bodyLines.join('\n');
    const approvals = out.response.pendingApprovals;

    if (approvals.length > 0) {
      const approvalIds = approvals.map((p) => p.id);
      const code = approvalCodeForRun(out.runId, approvalIds);
      const formatted = formatWhatsappTurnReplyWithApprovals({
        bodyText,
        approvals,
        code,
      });

      await this.deps.repo.updateConversation(thread.id, {
        whatsappApprovalBinding: {
          code,
          approvalIds,
          fullyDisplayed: formatted.fullyDisplayed,
          createdAt: new Date(),
        },
      });

      await this.deps.whatsapp.sendReply(actor, event.conversationId, {
        text: formatted.replyText,
        clientRequestId: clientReqId(event.messageId),
      });
      return { handled: true };
    }

    await this.deps.whatsapp.sendReply(actor, event.conversationId, {
      text: clampWhatsappReply(bodyText),
      clientRequestId: clientReqId(event.messageId),
    });

    return { handled: true };
  }
}
