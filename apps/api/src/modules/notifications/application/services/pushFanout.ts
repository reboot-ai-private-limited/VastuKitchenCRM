import { logger } from '@/shared/logging/logger.js';
import type { DeviceRepositoryPort, PushTarget } from '../../domain/device.repository.port.js';
import type { Notification } from '../../domain/notification.entity.js';
import type { PushMessage, PushSenderPort } from '../../domain/pushSender.port.js';

/** Android channel per notification family; the app creates the channels with these ids. */
export function channelFor(type: Notification['type']): string {
  if (type.startsWith('LEAD_') || type.startsWith('PROPOSAL_')) return 'sales';
  if (type.startsWith('PROJECT_') || type.startsWith('FILE_') || type.startsWith('OPS_'))
    return 'projects';
  return 'general';
}

/** One sender per push service; a missing one means that service is not configured. */
export type PushSenders = Partial<Record<PushTarget['provider'], PushSenderPort>>;

/** Sends a stored notification to the person's phones. Never throws: push is best-effort. */
export class PushFanout {
  constructor(
    private readonly devices: DeviceRepositoryPort,
    private readonly senders: PushSenders,
  ) {}

  async deliver(n: Notification, collapseKey?: string): Promise<void> {
    try {
      const targets = await this.devices.listPushTargets(n.userId);
      if (targets.length === 0) {
        logger.warn({ userId: n.userId, type: n.type }, 'push skipped: user has no push token');
        return;
      }
      const data: Record<string, string> = { notificationId: n.id, type: n.type };
      if (n.ref) {
        data['refKind'] = n.ref.kind;
        data['refId'] = n.ref.id;
        if (n.ref.postId) data['postId'] = n.ref.postId;
        if (n.ref.projectId) data['projectId'] = n.ref.projectId;
      }
      const message: PushMessage = {
        title: n.title,
        body: n.body,
        data,
        channelId: channelFor(n.type),
        ...(collapseKey ? { collapseKey } : {}),
      };

      const byProvider = new Map<PushTarget['provider'], string[]>();
      for (const t of targets) byProvider.set(t.provider, [...(byProvider.get(t.provider) ?? []), t.token]);

      // Each provider independently: APNs being down must not stop Android pushes, and vice versa.
      await Promise.all(
        [...byProvider].map(async ([provider, tokens]) => {
          const sender = this.senders[provider];
          if (!sender) {
            logger.warn({ userId: n.userId, provider }, 'push skipped: provider not configured');
            return;
          }
          try {
            const { invalidTokens } = await sender.send(tokens, message);
            logger.info(
              { userId: n.userId, type: n.type, provider, tokens: tokens.length, invalid: invalidTokens.length },
              'push sent',
            );
            await this.devices.removeTokens(invalidTokens);
          } catch (err) {
            logger.error({ err: String(err), provider, notificationId: n.id }, 'push send failed');
          }
        }),
      );
    } catch (err) {
      logger.error({ err: String(err), notificationId: n.id }, 'push fan-out failed');
    }
  }
}
