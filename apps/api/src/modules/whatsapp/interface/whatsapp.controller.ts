import type { Request, RequestHandler } from 'express';
import type {
  ListWhatsappConversationsQueryDto,
  ListWhatsappMessagesQueryDto,
  MarkWhatsappReadBodyDto,
  PaginatedDto,
  SendWhatsappMessageBodyDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { logger } from '@/shared/logging/logger.js';
import { verifyWaAgentWebhook } from '@/shared/whatsapp/waAgentWebhook.js';
import type { WhatsappActor } from '../application/services/whatsappAccess.js';
import type {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  ListWhatsappMessagesUseCase,
  MarkWhatsappReadUseCase,
  SendWhatsappMessageUseCase,
} from '../application/usecases/whatsapp.usecases.js';
import {
  toMarkReadResultDto,
  toSendMessageResultDto,
  toWhatsappConversationDto,
  toWhatsappMessageDto,
} from './whatsapp.mapper.js';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

function actorOf(req: Request): WhatsappActor {
  if (!req.user) throw AppError.unauthenticated();
  return {
    id: req.user.sub,
    role: req.user.role,
    isLead: req.user.isLead,
  };
}

export function makeWebhookController(
  useCase: HandleWhatsappWebhookUseCase,
  getWebhookSecret: () => string | undefined,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const secret = getWebhookSecret();
    if (!secret) {
      logger.error('WA_AGENT_WEBHOOK_SECRET is not configured');
      throw AppError.unavailable('WhatsApp webhook is not configured.');
    }

    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : (req as RequestWithRawBody).rawBody;
    if (!rawBody) {
      throw AppError.badRequest('Raw request body is required for webhook verification.');
    }

    const verified = verifyWaAgentWebhook({
      secret,
      rawBody,
      timestamp: req.header('x-waagent-timestamp') ?? undefined,
      signatureHeader: req.header('x-waagent-signature') ?? undefined,
    });

    if (!verified.ok) {
      logger.warn(
        { reason: verified.reason, delivery: req.header('x-waagent-delivery') ?? null },
        'Rejected unauthenticated WA AGENT webhook',
      );
      throw AppError.unauthenticated('Invalid webhook signature.');
    }

    let payload: unknown;
    if (Buffer.isBuffer(req.body)) {
      try {
        payload = JSON.parse(req.body.toString('utf8'));
      } catch {
        throw AppError.badRequest('Invalid JSON payload.');
      }
    } else {
      payload = req.body;
    }

    const result = await useCase.execute({
      payload,
      deliveryId: req.header('x-waagent-delivery') ?? undefined,
    });

    if (result.kind === 'challenge') {
      res.status(200).json({ challenge: result.challenge });
      return;
    }

    res.status(200).json({ ok: true, duplicate: result.duplicate });
  });
}

export function makeListConversationsController(
  useCase: ListWhatsappConversationsUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const query = req.query as unknown as ListWhatsappConversationsQueryDto;
    const { items, total } = await useCase.execute(actorOf(req), query);
    const data: PaginatedDto<WhatsappConversationDto> = {
      items: items.map(toWhatsappConversationDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
    sendSuccess(req, res, data, 'OK');
  });
}

export function makeListMessagesController(
  useCase: ListWhatsappMessagesUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const query = req.query as unknown as ListWhatsappMessagesQueryDto;
    const conversationId = String(req.params['id']);
    const { items, total } = await useCase.execute(actorOf(req), {
      conversationId,
      page: query.page,
      pageSize: query.pageSize,
      before: query.before,
    });
    const data: PaginatedDto<WhatsappMessageDto> = {
      items: items.map(toWhatsappMessageDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
    sendSuccess(req, res, data, 'OK');
  });
}

export function makeMarkReadController(useCase: MarkWhatsappReadUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const conversationId = String(req.params['id']);
    const body = (req.body ?? {}) as MarkWhatsappReadBodyDto;
    const state = await useCase.execute(actorOf(req), {
      conversationId,
      lastReadMessageId: body.lastReadMessageId,
    });
    sendSuccess(req, res, toMarkReadResultDto(state), 'Marked as read.');
  });
}

export function makeSendMessageController(useCase: SendWhatsappMessageUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const conversationId = String(req.params['id']);
    const body = req.body as SendWhatsappMessageBodyDto;
    const result = await useCase.execute(actorOf(req), {
      conversationId,
      text: body.text,
      clientRequestId: body.clientRequestId,
    });
    sendSuccess(req, res, toSendMessageResultDto(result), 'OK');
  });
}
