import type { Request, RequestHandler } from 'express';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from '../application/approvals.usecases.js';
import type {
  CreateConversationUseCase,
  DeleteConversationUseCase,
  GetConversationUseCase,
  ListConversationsUseCase,
  SubmitMessageFeedbackUseCase,
} from '../application/conversations.usecases.js';
import type {
  CancelAssistantFormUseCase,
  SubmitAssistantFormUseCase,
} from '../application/forms.usecases.js';
import type { ReindexSummary } from '../application/rag/indexer.service.js';
import type { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import type { AiActor } from '../domain/assistant.entities.js';

export function actorOf(req: Request): AiActor {
  if (!req.user) throw AppError.unauthenticated();
  return {
    id: req.user.sub,
    role: req.user.role,
    isLead: req.user.isLead,
  };
}

export const makeGetAssistantStatusController = (
  getStatus: GetAssistantStatusUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const actor = actorOf(req);
    sendSuccess(req, res, await getStatus.execute(actor), 'OK');
  });

export const makeCreateConversationController = (
  create: CreateConversationUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const data = await create.execute(actorOf(req), req.body);
    sendSuccess(req, res, data, 'Conversation created.', 201);
  });

export const makeListConversationsController = (list: ListConversationsUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await list.execute(actorOf(req)), 'OK');
  });

export const makeGetConversationController = (get: GetConversationUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(req, res, await get.execute(actorOf(req), String(req.params['id'])), 'OK');
  });

export const makeDeleteConversationController = (del: DeleteConversationUseCase): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await del.execute(actorOf(req), String(req.params['id'])),
      'Conversation deleted.',
    );
  });

export const makeSubmitMessageFeedbackController = (
  feedback: SubmitMessageFeedbackUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await feedback.execute(actorOf(req), String(req.params['id']), req.body),
      'Feedback saved.',
    );
  });

export const makeSubmitAssistantFormController = (
  submitForm: SubmitAssistantFormUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const data = await submitForm.execute(
      actorOf(req),
      String(req.params['id']),
      String(req.params['formId']),
      (req.body as { values: Record<string, unknown> }).values,
    );
    sendSuccess(req, res, data, 'Created.');
  });

export const makeCancelAssistantFormController = (
  cancelForm: CancelAssistantFormUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const data = await cancelForm.execute(
      actorOf(req),
      String(req.params['id']),
      String(req.params['formId']),
    );
    sendSuccess(req, res, data, 'Form cancelled.');
  });

export const makeConfirmApprovalController = (
  confirm: ConfirmPendingApprovalUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await confirm.execute(actorOf(req), String(req.params['id'])),
      'Action confirmed.',
    );
  });

export const makeRejectApprovalController = (
  reject: RejectPendingApprovalUseCase,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await reject.execute(actorOf(req), String(req.params['id'])),
      'Action rejected.',
    );
  });

export const makeReindexController = (
  runReindex: () => Promise<ReindexSummary>,
): RequestHandler =>
  asyncHandler(async (req, res) => {
    const actor = actorOf(req);
    if (actor.role !== 'ADMIN') {
      throw AppError.forbidden('Only admins may trigger knowledge reindexing.');
    }
    const summary = await runReindex();
    if (summary.failed > 0) {
      throw AppError.unavailable(
        `Knowledge reindex completed with ${summary.failed} failure(s).`,
        { summary },
      );
    }
    sendSuccess(req, res, summary, 'Knowledge index updated.');
  });
