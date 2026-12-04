import type { RequestHandler } from 'express';
import type { AssistantSseEventDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import type { RunAssistantTurnUseCase } from '../application/orchestrator.usecase.js';
import { actorOf } from './assistant.controller.js';

export function makeStreamAssistantMessageController(
  runTurn: RunAssistantTurnUseCase,
): RequestHandler {
  return async (req, res) => {
    let headersFlushed = false;

    const writeSse = (event: AssistantSseEventDto) => {
      if (res.writableEnded) return;
      if (!headersFlushed) {
        res.status(200).set({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders();
        headersFlushed = true;
      }
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };

    try {
      const actor = actorOf(req);
      await runTurn.execute({
        actor,
        conversationId: String(req.params['id']),
        content: String(req.body.content),
        emit: writeSse,
      });
      if (!res.writableEnded) res.end();
    } catch (err) {
      const appErr =
        err instanceof AppError
          ? err
          : AppError.internal('INTERNAL', undefined, err);

      if (!headersFlushed) {
        res.status(appErr.statusCode).json({
          success: false,
          error: { code: appErr.code, message: appErr.message },
        });
        return;
      }

      writeSse({ type: 'error', code: appErr.code, message: appErr.message });
      if (!res.writableEnded) res.end();
    }
  };
}
