import type { Request, RequestHandler } from 'express';
import { isSafeInlineMediaType, safeMediaContentType } from '@vastu/contracts';
import type {
  ListWhatsappConversationsQueryDto,
  ListWhatsappMessagesQueryDto,
  MarkWhatsappReadBodyDto,
  OpenWhatsappConversationBodyDto,
  PaginatedDto,
  ResolveWhatsappConversationBodyDto,
  SendWhatsappMessageBodyDto,
  SendWhatsappTemplateBodyDto,
  StartWhatsappConversationBodyDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import { logger } from '@/shared/logging/logger.js';
import {
  verifyWaAgentWebhook,
  waAgentWebhookTestEventSchema,
} from '@/shared/whatsapp/waAgentWebhook.js';
import type { WhatsappActor } from '../application/services/whatsappAccess.js';
import type { GetWhatsappMediaUseCase } from '../application/usecases/whatsapp.media.usecase.js';
import type {
  FindWhatsappConversationByPhoneUseCase,
  GetWhatsappConversationUseCase,
  OpenWhatsappConversationUseCase,
  ResolveWhatsappConversationUseCase,
} from '../application/usecases/whatsapp.ops.usecases.js';
import type {
  GetWhatsappTemplateHeaderUseCase,
  ListWhatsappTemplatesUseCase,
  SendWhatsappTemplateUseCase,
  StartWhatsappConversationUseCase,
} from '../application/usecases/whatsapp.templates.usecases.js';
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

/** The `data.challenge` of a `webhook.test` event, or null for anything else. */
function bootstrapChallengeOf(rawBody: Buffer): string | null {
  try {
    const parsed = waAgentWebhookTestEventSchema.safeParse(JSON.parse(rawBody.toString('utf8')));
    return parsed.success && parsed.data.data.challenge ? parsed.data.data.challenge : null;
  } catch {
    return null;
  }
}

export function makeWebhookController(
  useCase: HandleWhatsappWebhookUseCase,
  getWebhookSecret: () => string | undefined,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const secret = getWebhookSecret();

    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : (req as RequestWithRawBody).rawBody;

    if (!secret) {
      // Bootstrap: WA AGENT only reveals the signing secret AFTER the webhook is saved, and saving
      // needs this endpoint to echo a challenge. So, with no secret yet, answer ONLY that challenge.
      // It just reflects a random string (nothing is read or written); every real event stays 503.
      const challenge = rawBody ? bootstrapChallengeOf(rawBody) : null;
      if (challenge) {
        logger.warn(
          'WA_AGENT_WEBHOOK_SECRET is not set: answered the webhook verification challenge unsigned. Set the secret and restart.',
        );
        res.status(200).json({ challenge });
        return;
      }
      logger.error('WA_AGENT_WEBHOOK_SECRET is not configured');
      throw AppError.unavailable('WhatsApp webhook is not configured.');
    }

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

export function makeListTemplatesController(useCase: ListWhatsappTemplatesUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    sendSuccess(req, res, await useCase.execute(), 'OK');
  });
}

export function makeTemplateHeaderController(
  useCase: GetWhatsappTemplateHeaderUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const media = await useCase.execute(String(req.params['id']));
    // Shown in an <img> on our own pages: raster types only, anything else is not rendered inline.
    const inline = isSafeInlineMediaType(media.contentType);
    res.status(200).set({
      'Content-Type': safeMediaContentType(media.contentType),
      'Content-Security-Policy': "sandbox; default-src 'none'",
      ...(media.contentLength ? { 'Content-Length': String(media.contentLength) } : {}),
      'Content-Disposition': inline ? 'inline' : 'attachment',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    media.stream.on('error', () => res.destroy());
    res.on('close', () => media.stream.destroy());
    media.stream.pipe(res);
  });
}

export function makeSendTemplateController(useCase: SendWhatsappTemplateUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const body = req.body as SendWhatsappTemplateBodyDto;
    const result = await useCase.execute(actorOf(req), {
      conversationId: String(req.params['id']),
      templateId: body.templateId,
      variables: body.variables,
      headerMediaLink: body.headerMediaLink,
      clientRequestId: body.clientRequestId,
    });
    sendSuccess(req, res, toSendMessageResultDto(result), 'OK');
  });
}

export function makeStartConversationController(
  useCase: StartWhatsappConversationUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const body = req.body as StartWhatsappConversationBodyDto;
    const { conversation, result } = await useCase.execute(actorOf(req), {
      phone: body.phone,
      name: body.name,
      templateId: body.templateId,
      variables: body.variables,
      headerMediaLink: body.headerMediaLink,
      clientRequestId: body.clientRequestId,
    });
    sendSuccess(
      req,
      res,
      { ...toSendMessageResultDto(result), conversation: toWhatsappConversationDto(conversation) },
      'OK',
    );
  });
}

export function makeResolveController(useCase: ResolveWhatsappConversationUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const body = req.body as ResolveWhatsappConversationBodyDto;
    const result = await useCase.execute(actorOf(req), {
      conversationId: String(req.params['id']),
      resolved: body.resolved,
    });
    sendSuccess(req, res, result, 'OK');
  });
}

export function makeFindByPhoneController(
  useCase: FindWhatsappConversationByPhoneUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const found = await useCase.execute(actorOf(req), { phone: String(req.query['phone'] ?? '') });
    sendSuccess(req, res, found ? toWhatsappConversationDto(found) : null, 'OK');
  });
}

export function makeOpenConversationController(
  useCase: OpenWhatsappConversationUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const body = req.body as OpenWhatsappConversationBodyDto;
    const opened = await useCase.execute(actorOf(req), { phone: body.phone, name: body.name });
    sendSuccess(req, res, toWhatsappConversationDto(opened), 'OK');
  });
}

export function makeGetConversationController(
  useCase: GetWhatsappConversationUseCase,
): RequestHandler {
  return asyncHandler(async (req, res) => {
    const found = await useCase.execute(actorOf(req), { conversationId: String(req.params['id']) });
    sendSuccess(req, res, toWhatsappConversationDto(found), 'OK');
  });
}

export function makeMediaController(useCase: GetWhatsappMediaUseCase): RequestHandler {
  return asyncHandler(async (req, res) => {
    const media = await useCase.execute(actorOf(req), { messageId: String(req.params['id']) });
    // The file is customer-controlled: only allowlisted raster/audio/video/PDF types are shown
    // inline; SVG, HTML and anything unknown become an opaque download.
    const inline = isSafeInlineMediaType(media.contentType);
    res.status(200).set({
      'Content-Type': safeMediaContentType(media.contentType),
      'Content-Security-Policy': "sandbox; default-src 'none'",
      ...(media.contentLength ? { 'Content-Length': String(media.contentLength) } : {}),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}${
        media.filename ? `; filename*=UTF-8''${encodeURIComponent(media.filename)}` : ''
      }`,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    media.stream.on('error', () => res.destroy());
    res.on('close', () => media.stream.destroy());
    media.stream.pipe(res);
  });
}
