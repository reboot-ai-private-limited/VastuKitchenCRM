import type {
  CreateStockItemBodyDto,
  PaginatedDto,
  StockItemDto,
  StockMovementBodyDto,
  StockMovementDto,
  StockSummaryDto,
  UpdateStockItemBodyDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

const enc = encodeURIComponent;

export const STOCK_PAGE_SIZE = 20;

export type StockListParams = {
  page: number;
  pageSize?: number;
  search?: string;
  category?: string;
  lowOnly?: boolean;
  includeArchived?: boolean;
};

export const listStockItems = (p: StockListParams, signal?: AbortSignal) => {
  const parts = [`page=${p.page}`, `pageSize=${p.pageSize ?? STOCK_PAGE_SIZE}`];
  if (p.search) parts.push(`search=${enc(p.search)}`);
  if (p.category) parts.push(`category=${enc(p.category)}`);
  if (p.lowOnly) parts.push('lowOnly=true');
  if (p.includeArchived) parts.push('includeArchived=true');
  return request<PaginatedDto<StockItemDto>>('GET', `/stocks/items?${parts.join('&')}`, undefined, {
    signal,
  });
};

export const getStockSummary = (signal?: AbortSignal) =>
  request<StockSummaryDto>('GET', '/stocks/summary', undefined, { signal });

export const createStockItem = (body: CreateStockItemBodyDto) =>
  request<StockItemDto>('POST', '/stocks/items', body);

export const updateStockItem = (itemId: string, body: UpdateStockItemBodyDto) =>
  request<StockItemDto>('PATCH', `/stocks/items/${enc(itemId)}`, body);

export const recordStockMovement = (itemId: string, body: StockMovementBodyDto) =>
  request<{ item: StockItemDto; movement: StockMovementDto }>(
    'POST',
    `/stocks/items/${enc(itemId)}/movements`,
    body,
  );

export const listStockMovements = (itemId: string, page: number, signal?: AbortSignal) =>
  request<PaginatedDto<StockMovementDto>>(
    'GET',
    `/stocks/items/${enc(itemId)}/movements?page=${page}&pageSize=${STOCK_PAGE_SIZE}`,
    undefined,
    { signal },
  );
