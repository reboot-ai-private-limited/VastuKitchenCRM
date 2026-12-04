import type { Request, RequestHandler } from 'express';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { WhatsappEventBus, WhatsappStreamEvent } from '../application/services/whatsappEvents.js';
import type { StreamTicketStore } from '../application/services/streamTickets.js';
import type { WhatsappAccess, WhatsappActor } from '../application/services/whatsappAccess.js';

const HEARTBEAT_MS = 25_000;
/** The stream ends on its own so a client must re-ticket, which re-checks who it is. */
const MAX_LIFETIME_MS = 15 * 60_000;

export function makeStreamTicketController(
  tickets: StreamTicketStore,
  isEnabled: () => boolean,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    if (!isEnabled()) throw AppError.unavailable('Live updates are turned off.');
    if (!req.user) throw AppError.unauthenticated();
    const actor: WhatsappActor = {
      id: req.user.sub,
      role: req.user.role,
      isLead: req.user.isLead,
    };
    sendSuccess(req, res, { ticket: tickets.issue(actor) }, 'OK');
  });
}

export function makeStreamController(deps: {
  tickets: StreamTicketStore;
  bus: WhatsappEventBus;
  access: WhatsappAccess;
  isEnabled: () => boolean;
  isPilotAdminOnly?: () => boolean;
}): RequestHandler {
  return (req: Request, res) => {
    if (!deps.isEnabled()) {
      res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Live updates are off.' } });
      return;
    }
    const ticket = typeof req.query['ticket'] === 'string' ? req.query['ticket'] : '';
    const actor = ticket ? deps.tickets.redeem(ticket) : null;
    if (!actor) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid or expired ticket.' } });
      return;
    }
    if (deps.isPilotAdminOnly?.() && actor.role !== 'ADMIN') {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Restricted to pilot admins.' } });
      return;
    }

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');

    const forward = async (event: WhatsappStreamEvent): Promise<void> => {
      if (event.type === 'read.updated') {
        if (event.userId !== actor.id) return;
      } else {
        try {
          await deps.access.loadAuthorizedConversation(actor, event.conversationId);
        } catch {
          return; // not visible to this person: drop silently
        }
      }
      if (res.writableEnded) return;
      const payload = {
        type: event.type,
        conversationId: event.conversationId,
        ...(event.messageId ? { messageId: event.messageId } : {}),
      };
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const unsubscribe = deps.bus.subscribe((e) => {
      void forward(e);
    });
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': keep-alive\n\n');
    }, HEARTBEAT_MS);
    const lifetime = setTimeout(() => res.end(), MAX_LIFETIME_MS);

    const cleanup = () => {
      unsubscribe();
      clearInterval(heartbeat);
      clearTimeout(lifetime);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  };
}
