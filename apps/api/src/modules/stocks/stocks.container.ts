import type { Router } from 'express';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import {
  CreateStockItemUseCase,
  ListMovementsUseCase,
  ListStockItemsUseCase,
  RecordMovementUseCase,
  StockSummaryUseCase,
  UpdateStockItemUseCase,
} from './application/usecases/stocks.usecases.js';
import { IdentityUserDirectory } from './infrastructure/gateways.adapter.js';
import { MongoStockRepository } from './infrastructure/mongoStock.adapter.js';
import * as c from './interface/stocks.controller.js';
import { toItemDto, toMovementDto } from './interface/stocks.mapper.js';
import { buildStocksRouter } from './interface/stocks.route.js';
import type { StocksPublicContract } from './stocks.public.js';

export interface StocksContainer {
  contract: StocksPublicContract;
  /** Mounted at `/api/stocks`. */
  buildRouter: () => Router;
}

export interface StocksDeps {
  identity: IdentityPublicContract;
}

export function buildStocksContainer(deps: StocksDeps): StocksContainer {
  const repo = new MongoStockRepository();
  const directory = new IdentityUserDirectory(deps.identity);
  const now = () => new Date();
  const listItems = new ListStockItemsUseCase(repo);
  const createItem = new CreateStockItemUseCase(repo, now);
  const updateItem = new UpdateStockItemUseCase(repo);
  const recordMovement = new RecordMovementUseCase(repo, directory, now);
  const listMovements = new ListMovementsUseCase(repo, directory);
  const summary = new StockSummaryUseCase(repo);

  return {
    contract: {
      searchCatalog: async (search, limit) =>
        (await repo.searchCatalog(search, limit)).map((i) => ({
          id: i.id,
          name: i.name,
          unit: i.unit,
          rate: i.rate,
        })),
      listItems: async (q) => {
        const { items, total } = await listItems.execute(q);
        return {
          items: items.map(toItemDto),
          page: q.page,
          pageSize: q.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
        };
      },
      getSummary: () => summary.execute(),
      createItem: async (actor, body) => toItemDto(await createItem.execute(actor, body)),
      updateItem: async (itemId, body) => toItemDto(await updateItem.execute(itemId, body)),
      recordMovement: async (actor, itemId, body) => {
        const { item, view } = await recordMovement.execute(actor, itemId, body);
        return { item: toItemDto(item), movement: toMovementDto(view) };
      },
      listMovements: async (itemId, q) => {
        const { items, total } = await listMovements.execute(itemId, q);
        return {
          items: items.map(toMovementDto),
          page: q.page,
          pageSize: q.pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
        };
      },
    },
    buildRouter: () =>
      buildStocksRouter({
        list: c.makeList(listItems),
        create: c.makeCreate(createItem),
        update: c.makeUpdate(updateItem),
        record: c.makeRecord(recordMovement),
        movements: c.makeMovements(listMovements),
        summary: c.makeSummary(summary),
      }),
  };
}
