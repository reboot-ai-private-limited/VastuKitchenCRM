import type {
  CreateStockItemBodyDto,
  StockUnit,
  ListStockItemsQueryDto,
  PaginatedDto,
  StockItemDto,
  StockMovementBodyDto,
  StockMovementDto,
  StockSummaryDto,
  UpdateStockItemBodyDto,
} from '@vastu/contracts';

export interface CatalogEntry {
  id: string;
  name: string;
  unit: StockUnit;
  rate: number | null;
}

/** The only thing another module may import from `stocks/`. */
export interface StocksPublicContract {
  /** Read-only product search for the quotation builder. */
  searchCatalog(search: string | undefined, limit: number): Promise<CatalogEntry[]>;
  listItems(query: ListStockItemsQueryDto): Promise<PaginatedDto<StockItemDto>>;
  getSummary(): Promise<StockSummaryDto>;
  createItem(actor: { id: string }, body: CreateStockItemBodyDto): Promise<StockItemDto>;
  updateItem(itemId: string, body: UpdateStockItemBodyDto, actor?: { id: string }): Promise<StockItemDto>;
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
