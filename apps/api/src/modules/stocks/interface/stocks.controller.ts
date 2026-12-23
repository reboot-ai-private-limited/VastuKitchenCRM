import type { Request, RequestHandler } from 'express';
import type { ListStockItemsQueryDto } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { asyncHandler } from '@/shared/http/asyncHandler.js';
import { sendSuccess } from '@/shared/http/response.util.js';
import type { StocksPublicContract } from '../stocks.public.js';

const actorOf = (req: Request): { id: string } => {
  if (!req.user) throw AppError.unauthenticated();
  return { id: req.user.sub };
};
const itemId = (req: Request): string => String(req.params['itemId']);

/** The old Stocks screens, now backed by Inventory's products and stock moves. */
export function makeStocksControllers(stocks: StocksPublicContract) {
  const list: RequestHandler = asyncHandler(async (req, res) => {
    sendSuccess(req, res, await stocks.listItems(req.query as unknown as ListStockItemsQueryDto));
  });
  const create: RequestHandler = asyncHandler(async (req, res) => {
    sendSuccess(req, res, await stocks.createItem(actorOf(req), req.body), 'Item added.', 201);
  });
  const update: RequestHandler = asyncHandler(async (req, res) => {
    sendSuccess(req, res, await stocks.updateItem(itemId(req), req.body, actorOf(req)), 'Item updated.');
  });
  const record: RequestHandler = asyncHandler(async (req, res) => {
    sendSuccess(
      req,
      res,
      await stocks.recordMovement(actorOf(req), itemId(req), req.body),
      'Stock recorded.',
      201,
    );
  });
  const movements: RequestHandler = asyncHandler(async (req, res) => {
    const q = req.query as unknown as { page: number; pageSize: number };
    sendSuccess(req, res, await stocks.listMovements(itemId(req), q));
  });
  const summary: RequestHandler = asyncHandler(async (req, res) => {
    sendSuccess(req, res, await stocks.getSummary());
  });
  return { list, create, update, record, movements, summary };
}
