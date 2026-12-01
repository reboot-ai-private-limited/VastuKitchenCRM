import { Router, type RequestHandler } from 'express';
import {
  listWhatsappConversationsQuerySchema,
  listWhatsappMessagesQuerySchema,
  markWhatsappReadBodySchema,
  markWhatsappReadResultSchema,
  sendWhatsappMessageBodySchema,
  sendWhatsappMessageResultSchema,
  whatsappConversationIdParamsSchema,
  whatsappConversationPageSchema,
  whatsappMessagePageSchema,
} from '@vastu/contracts';
import { requireSection } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['WhatsApp'];
const security = [{ bearerAuth: [] }];

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/whatsapp/conversations',
  tags: TAG,
  security,
  summary: 'List WhatsApp inbox conversations scoped by WhatsApp permission and CRM ownership',
  request: { query: listWhatsappConversationsQuerySchema },
  responses: {
    200: okResponse('A page of conversations', whatsappConversationPageSchema),
    403: errorResponse('Forbidden'),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/whatsapp/conversations/{id}/messages',
  tags: TAG,
  security,
  summary: 'List paginated message history for an authorized WhatsApp conversation',
  request: {
    params: whatsappConversationIdParamsSchema,
    query: listWhatsappMessagesQuerySchema,
  },
  responses: {
    200: okResponse('A page of messages', whatsappMessagePageSchema),
    403: errorResponse('Forbidden'),
    404: errorResponse('Conversation not found'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/conversations/{id}/read',
  tags: TAG,
  security,
  summary: 'Mark an authorized WhatsApp conversation as read for the current staff member only',
  request: {
    params: whatsappConversationIdParamsSchema,
    body: { content: { 'application/json': { schema: markWhatsappReadBodySchema } } },
  },
  responses: {
    200: okResponse('Read state updated', markWhatsappReadResultSchema),
    403: errorResponse('Forbidden'),
    404: errorResponse('Conversation not found'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/conversations/{id}/messages',
  tags: TAG,
  security,
  summary: 'Send a free-text WhatsApp reply with idempotent request tracking',
  request: {
    params: whatsappConversationIdParamsSchema,
    body: { content: { 'application/json': { schema: sendWhatsappMessageBodySchema } } },
  },
  responses: {
    200: okResponse('Reply recorded and sent (or confirmed failed/uncertain)', sendWhatsappMessageResultSchema),
    403: errorResponse('Forbidden'),
    404: errorResponse('Conversation not found'),
    409: errorResponse('24-hour reply window closed'),
    503: errorResponse('Outbound replies paused or provider unconfigured'),
  },
});

export interface WhatsappControllers {
  webhook: RequestHandler;
  listConversations: RequestHandler;
  listMessages: RequestHandler;
  markRead: RequestHandler;
  sendMessage: RequestHandler;
  /** Optional runtime pilot gate: when true, restricts staff inbox routes to ADMIN only. */
  isPilotAdminOnly?: () => boolean;
}

export function buildWhatsappRouter(c: WhatsappControllers): Router {
  const router = Router();

  // Signed by WA AGENT via HMAC-SHA256 (`X-WAAgent-Signature`); does not use staff JWTs.
  router.post('/webhook', c.webhook);

  router.use(authenticate, requireSection('whatsapp', 'VIEW'));
  router.use((req, _res, next) => {
    if (c.isPilotAdminOnly?.() && req.user?.role !== 'ADMIN') {
      return next(AppError.forbidden('WhatsApp inbox is currently restricted to pilot admins.'));
    }
    next();
  });

  router.get(
    '/conversations',
    validate({ query: listWhatsappConversationsQuerySchema }),
    c.listConversations,
  );
  router.get(
    '/conversations/:id/messages',
    validate({
      params: whatsappConversationIdParamsSchema,
      query: listWhatsappMessagesQuerySchema,
    }),
    c.listMessages,
  );
  router.post(
    '/conversations/:id/read',
    validate({
      params: whatsappConversationIdParamsSchema,
      body: markWhatsappReadBodySchema,
    }),
    c.markRead,
  );
  router.post(
    '/conversations/:id/messages',
    requireSection('whatsapp', 'EDIT'),
    validate({
      params: whatsappConversationIdParamsSchema,
      body: sendWhatsappMessageBodySchema,
    }),
    c.sendMessage,
  );

  return router;
}
