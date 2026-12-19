import type { Router } from 'express';
import { makeStocksControllers } from './interface/stocks.controller.js';
import { buildStocksRouter } from './interface/stocks.route.js';
import type { StocksPublicContract } from './stocks.public.js';

export interface StocksContainer {
  contract: StocksPublicContract;
  /** Mounted at `/api/stocks`. */
  buildRouter: () => Router;
}

/**
 * Stocks is now a doorway onto Inventory: the same routes and contract the mobile app, the
 * assistant and the quotation picker already use, with one source of truth behind them.
 */
export function buildStocksContainer(deps: { stocks: StocksPublicContract }): StocksContainer {
  return {
    contract: deps.stocks,
    buildRouter: () => buildStocksRouter(makeStocksControllers(deps.stocks)),
  };
}
