import { Router, type RequestHandler } from 'express';
import {
  listWhatsappConversationsQuerySchema,
  listWhatsappMessagesQuerySchema,
  markWhatsappReadBodySchema,
  openWhatsappConversationBodySchema,
  whatsappConversationSchema,
  findWhatsappConversationByPhoneQuerySchema,
  markWhatsappReadResultSchema,
  resolveWhatsappConversationBodySchema,
  sendWhatsappMessageBodySchema,
  sendWhatsappMessageResultSchema,
  sendWhatsappTemplateBodySchema,
  startWhatsappConversationBodySchema,
  startWhatsappConversationResultSchema,
  whatsappStreamTicketSchema,
  whatsappTemplateListSchema,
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
  method: 'post',
  path: '/api/whatsapp/conversations/open',
  tags: TAG,
  security,
  summary: 'The chat room for a number, made if there is none. Sends nothing',
  request: { body: { content: { 'application/json': { schema: openWhatsappConversationBodySchema } } } },
  responses: {
    200: okResponse('The conversation', whatsappConversationSchema),
    404: errorResponse('The number belongs to someone else'),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/whatsapp/conversations/{id}',
  tags: TAG,
  security,
  summary: 'One authorised conversation',
  request: { params: whatsappConversationIdParamsSchema },
  responses: {
    200: okResponse('The conversation', whatsappConversationSchema),
    404: errorResponse('Conversation not found'),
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

const idParams = { params: whatsappConversationIdParamsSchema };

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/whatsapp/templates',
  tags: TAG,
  security,
  summary: 'Approved WhatsApp templates that staff may send from the inbox',
  responses: { 200: okResponse('Templates', whatsappTemplateListSchema) },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/conversations',
  tags: TAG,
  security,
  summary: 'Start a conversation with any number by sending an approved template',
  request: { body: { content: { 'application/json': { schema: startWhatsappConversationBodySchema } } } },
  responses: {
    200: okResponse('Template recorded and sent', startWhatsappConversationResultSchema),
    404: errorResponse('No lead with that number is assigned to you'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/conversations/{id}/template-messages',
  tags: TAG,
  security,
  summary: 'Send an approved template into a conversation, even after the 24-hour window',
  request: {
    ...idParams,
    body: { content: { 'application/json': { schema: sendWhatsappTemplateBodySchema } } },
  },
  responses: { 200: okResponse('Template recorded and sent', sendWhatsappMessageResultSchema) },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/conversations/{id}/resolve',
  tags: TAG,
  security,
  summary: 'Resolve or reopen a conversation',
  request: {
    ...idParams,
    body: { content: { 'application/json': { schema: resolveWhatsappConversationBodySchema } } },
  },
  responses: { 200: okResponse('Status updated', whatsappStreamTicketSchema.partial()) },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/whatsapp/messages/{id}/media',
  tags: TAG,
  security,
  summary: "Stream a customer's attachment (authorised like the conversation itself)",
  request: { params: whatsappConversationIdParamsSchema },
  responses: { 200: { description: 'The file' }, 404: errorResponse('Not found'), 410: errorResponse('Gone') },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/whatsapp/stream-ticket',
  tags: TAG,
  security,
  summary: 'Single-use 30-second ticket for opening the live event stream',
  responses: { 200: okResponse('Ticket', whatsappStreamTicketSchema) },
});

export interface WhatsappControllers {
  webhook: RequestHandler;
  listConversations: RequestHandler;
  listMessages: RequestHandler;
  markRead: RequestHandler;
  sendMessage: RequestHandler;
  listTemplates: RequestHandler;
  templateHeader: RequestHandler;
  sendTemplate: RequestHandler;
  startConversation: RequestHandler;
  resolve: RequestHandler;
  findByPhone: RequestHandler;
  openConversation: RequestHandler;
  getConversation: RequestHandler;
  media: RequestHandler;
  streamTicket: RequestHandler;
  stream: RequestHandler;
  /** Optional runtime pilot gate: when true, restricts staff inbox routes to ADMIN only. */
  isPilotAdminOnly?: () => boolean;
}

export function buildWhatsappRouter(c: WhatsappControllers): Router {
  const router = Router();

  // Signed by WA AGENT via HMAC-SHA256 (`X-WAAgent-Signature`); does not use staff JWTs.
  router.post('/webhook', c.webhook);
  // Opened with a single-use ticket (EventSource cannot send headers), not a staff JWT.
  router.get('/stream', c.stream);

  router.use(authenticate, requireSection('whatsapp', 'VIEW'));
  router.use((req, _res, next) => {
    if (c.isPilotAdminOnly?.() && req.user?.role !== 'ADMIN') {
      return next(AppError.forbidden('WhatsApp inbox is currently restricted to pilot admins.'));
    }
    next();
  });

  router.get('/templates', c.listTemplates);
  router.get(
    '/templates/:id/header',
    validate({ params: whatsappConversationIdParamsSchema }),
    c.templateHeader,
  );
  router.post('/stream-ticket', c.streamTicket);
  router.get(
    '/conversations/by-phone',
    validate({ query: findWhatsappConversationByPhoneQuerySchema }),
    c.findByPhone,
  );
  router.post(
    '/conversations/open',
    validate({ body: openWhatsappConversationBodySchema }),
    c.openConversation,
  );
  router.get(
    '/conversations/:id',
    validate({ params: whatsappConversationIdParamsSchema }),
    c.getConversation,
  );
  router.get('/messages/:id/media', validate({ params: whatsappConversationIdParamsSchema }), c.media);
  router.post(
    '/conversations',
    requireSection('whatsapp', 'EDIT'),
    validate({ body: startWhatsappConversationBodySchema }),
    c.startConversation,
  );
  router.post(
    '/conversations/:id/template-messages',
    requireSection('whatsapp', 'EDIT'),
    validate({
      params: whatsappConversationIdParamsSchema,
      body: sendWhatsappTemplateBodySchema,
    }),
    c.sendTemplate,
  );
  router.post(
    '/conversations/:id/resolve',
    requireSection('whatsapp', 'EDIT'),
    validate({
      params: whatsappConversationIdParamsSchema,
      body: resolveWhatsappConversationBodySchema,
    }),
    c.resolve,
  );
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
