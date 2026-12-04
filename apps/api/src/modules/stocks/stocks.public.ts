import type {
  CreateStockItemBodyDto,
  ListStockItemsQueryDto,
  PaginatedDto,
  StockItemDto,
  StockMovementBodyDto,
  StockMovementDto,
  StockSummaryDto,
  UpdateStockItemBodyDto,
} from '@vastu/contracts';

/** The only thing another module may import from `stocks/`. */
export interface StocksPublicContract {
  listItems(query: ListStockItemsQueryDto): Promise<PaginatedDto<StockItemDto>>;
  getSummary(): Promise<StockSummaryDto>;
  createItem(actor: { id: string }, body: CreateStockItemBodyDto): Promise<StockItemDto>;
  updateItem(itemId: string, body: UpdateStockItemBodyDto): Promise<StockItemDto>;
  recordMovement(
    actor: { id: string },
    itemId: string,
    body: StockMovementBodyDto,
  ): Promise<{ item: StockItemDto; movement: StockMovementDto }>;
  listMovements(
    itemId: string,
    query: { page: number; pageSize: number },
  ): Promise<PaginatedDto<StockMovementDto>>;
}
