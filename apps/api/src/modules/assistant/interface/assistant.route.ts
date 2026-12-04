import { Router, type RequestHandler } from 'express';
import {
  assistantApprovalDecisionResultSchema,
  assistantConversationDetailSchema,
  assistantConversationListSchema,
  assistantConversationSummarySchema,
  assistantFormParamsSchema,
  assistantFormSubmitResultSchema,
  assistantIdParamsSchema,
  assistantMessageFeedbackBodySchema,
  assistantMessageFeedbackSchema,
  assistantStatusSchema,
  createAssistantConversationBodySchema,
  sendAssistantMessageBodySchema,
  submitAssistantFormBodySchema,
} from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { authenticate } from '@/shared/http/authenticate.middleware.js';
import { errorResponse, okResponse, openApiRegistry } from '@/shared/http/swagger.util.js';
import { validate } from '@/shared/http/validate.middleware.js';

const TAG = ['Assistant'];
const security = [{ bearerAuth: [] }];

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/assistant/status',
  tags: TAG,
  security,
  summary: 'Check AI assistant availability and role-filtered quick-prompts for the signed-in staff user',
  responses: {
    200: okResponse('Assistant status', assistantStatusSchema),
    401: errorResponse('Unauthenticated'),
    403: errorResponse('Forbidden'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/conversations',
  tags: TAG,
  security,
  summary: 'Start a new assistant conversation thread for the signed-in staff user',
  request: {
    body: { content: { 'application/json': { schema: createAssistantConversationBodySchema } } },
  },
  responses: {
    201: okResponse('Conversation created', assistantConversationSummarySchema),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/assistant/conversations',
  tags: TAG,
  security,
  summary: 'List own assistant conversations',
  responses: {
    200: okResponse('Conversations', assistantConversationListSchema),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/assistant/conversations/{id}',
  tags: TAG,
  security,
  summary: 'Load an assistant conversation and its messages',
  request: { params: assistantIdParamsSchema },
  responses: {
    200: okResponse('Conversation detail', assistantConversationDetailSchema),
    404: errorResponse('Conversation not found'),
  },
});

openApiRegistry.registerPath({
  method: 'delete',
  path: '/api/assistant/conversations/{id}',
  tags: TAG,
  security,
  summary: 'Soft-delete an own assistant conversation',
  request: { params: assistantIdParamsSchema },
  responses: {
    200: okResponse('Deleted', assistantIdParamsSchema.partial()),
    404: errorResponse('Conversation not found'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/conversations/{id}/messages',
  tags: TAG,
  security,
  summary: 'Send a prompt into an assistant conversation and stream the SSE response',
  request: {
    params: assistantIdParamsSchema,
    body: { content: { 'application/json': { schema: sendAssistantMessageBodySchema } } },
  },
  responses: {
    200: { description: 'SSE stream (`text/event-stream`)' },
    404: errorResponse('Conversation not found'),
    503: errorResponse('AI assistant disabled or unconfigured'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/messages/{id}/feedback',
  tags: TAG,
  security,
  summary: 'Record thumbs up/down feedback on an assistant reply',
  request: {
    params: assistantIdParamsSchema,
    body: { content: { 'application/json': { schema: assistantMessageFeedbackBodySchema } } },
  },
  responses: {
    200: okResponse('Feedback saved', assistantMessageFeedbackSchema),
    404: errorResponse('Message not found'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/messages/{id}/forms/{formId}/submit',
  tags: TAG,
  security,
  summary: 'Validate and submit an inline Vaastu Agent creation form',
  request: {
    params: assistantFormParamsSchema,
    body: { content: { 'application/json': { schema: submitAssistantFormBodySchema } } },
  },
  responses: {
    200: okResponse('Form submitted', assistantFormSubmitResultSchema),
    400: errorResponse('Validation failed'),
    404: errorResponse('Form not found'),
    409: errorResponse('Form cancelled or duplicate'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/messages/{id}/forms/{formId}/cancel',
  tags: TAG,
  security,
  summary: 'Cancel an open inline Vaastu Agent creation form',
  request: { params: assistantFormParamsSchema },
  responses: {
    200: okResponse('Form cancelled', assistantFormSubmitResultSchema),
    404: errorResponse('Form not found'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/approvals/{id}/confirm',
  tags: TAG,
  security,
  summary: 'Confirm and execute a pending WRITE_APPROVAL action after re-verifying live permissions',
  request: { params: assistantIdParamsSchema },
  responses: {
    200: okResponse('Approval confirmed', assistantApprovalDecisionResultSchema),
    403: errorResponse('Permission revoked'),
    404: errorResponse('Approval not found'),
    409: errorResponse('Approval expired or already rejected'),
  },
});

openApiRegistry.registerPath({
  method: 'post',
  path: '/api/assistant/approvals/{id}/reject',
  tags: TAG,
  security,
  summary: 'Reject a pending WRITE_APPROVAL action',
  request: { params: assistantIdParamsSchema },
  responses: {
    200: okResponse('Approval rejected', assistantApprovalDecisionResultSchema),
    404: errorResponse('Approval not found'),
  },
});

export interface AssistantControllers {
  status: RequestHandler;
  agentLogs?: RequestHandler;
  usage?: RequestHandler;
  createConversation?: RequestHandler;
  listConversations?: RequestHandler;
  getConversation?: RequestHandler;
  deleteConversation?: RequestHandler;
  sendMessage?: RequestHandler;
  submitFeedback?: RequestHandler;
  submitForm?: RequestHandler;
  cancelForm?: RequestHandler;
  confirmApproval?: RequestHandler;
  rejectApproval?: RequestHandler;
  reindex?: RequestHandler;
  isPilotAdminOnly?: () => boolean;
  verifyAdmin?: (id: string) => Promise<boolean>;
}

export function buildAssistantRouter(c: AssistantControllers): Router {
  const router = Router();

  router.use(authenticate, async (req, _res, next) => {
    try {
    if (!req.user) return next(AppError.unauthenticated());
    if (req.user.role !== 'ADMIN' || (c.verifyAdmin && !(await c.verifyAdmin(req.user.sub)))) {
      return next(AppError.forbidden('Vaastu Agent is available to active admins only.'));
    }
    next();
    } catch (error) {
      next(error);
    }
  });

  router.get('/status', c.status);
  if (c.agentLogs) router.get('/logs', c.agentLogs);
  if (c.usage) router.get('/usage', c.usage);

  if (c.createConversation) {
    router.post(
      '/conversations',
      validate({ body: createAssistantConversationBodySchema }),
      c.createConversation,
    );
  }
  if (c.listConversations) {
    router.get('/conversations', c.listConversations);
  }
  if (c.getConversation) {
    router.get(
      '/conversations/:id',
      validate({ params: assistantIdParamsSchema }),
      c.getConversation,
    );
  }
  if (c.deleteConversation) {
    router.delete(
      '/conversations/:id',
      validate({ params: assistantIdParamsSchema }),
      c.deleteConversation,
    );
  }
  if (c.sendMessage) {
    router.post(
      '/conversations/:id/messages',
      validate({ params: assistantIdParamsSchema, body: sendAssistantMessageBodySchema }),
      c.sendMessage,
    );
  }
  if (c.submitFeedback) {
    router.post(
      '/messages/:id/feedback',
      validate({ params: assistantIdParamsSchema, body: assistantMessageFeedbackBodySchema }),
      c.submitFeedback,
    );
  }
  if (c.submitForm) {
    router.post(
      '/messages/:id/forms/:formId/submit',
      validate({ params: assistantFormParamsSchema, body: submitAssistantFormBodySchema }),
      c.submitForm,
    );
  }
  if (c.cancelForm) {
    router.post(
      '/messages/:id/forms/:formId/cancel',
      validate({ params: assistantFormParamsSchema }),
      c.cancelForm,
    );
  }
  if (c.confirmApproval) {
    router.post(
      '/approvals/:id/confirm',
      validate({ params: assistantIdParamsSchema }),
      c.confirmApproval,
    );
  }
  if (c.rejectApproval) {
    router.post(
      '/approvals/:id/reject',
      validate({ params: assistantIdParamsSchema }),
      c.rejectApproval,
    );
  }
  if (c.reindex) {
    router.post('/reindex', c.reindex);
  }

  return router;
}
