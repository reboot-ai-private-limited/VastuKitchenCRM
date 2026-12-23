import type {
  CatalogVariantDto,
  CreateCutPiecesBodyDto,
  CutPieceDto,
  CuttableSizeDto,
  CreateReturnBodyDto,
  CreateTransferBodyDto,
  DeliveryDto,
  MasterDto,
  PaginatedDto,
  ReceiptDto,
  ReturnableDto,
  ReturnFiltersDto,
  ReturnKind,
  ReturnOrderDto,
  StockReturnDto,
  TransferDto,
  ValidateDeliveryBodyDto,
  ValidateReceiptBodyDto,
} from '@vastu/contracts';
import { request } from '@/lib/api/client';

const PAGE = 'page=1&pageSize=50';

/** Receipts and deliveries still waiting (READY), oldest work first as the server orders them. */
export const listReadyReceipts = (signal?: AbortSignal) =>
  request<PaginatedDto<ReceiptDto>>('GET', `/inventory/receipts?status=READY&${PAGE}&sortOrder=asc`, undefined, {
    signal,
  });

export const listReadyDeliveries = (signal?: AbortSignal) =>
  request<PaginatedDto<DeliveryDto>>('GET', `/inventory/deliveries?status=READY&${PAGE}&sortOrder=asc`, undefined, {
    signal,
  });

/** The deliveries of the orders made for one project. */
export const listProjectDeliveries = (projectId: string, signal?: AbortSignal) =>
  request<PaginatedDto<DeliveryDto>>(
    'GET',
    `/inventory/deliveries?projectId=${encodeURIComponent(projectId)}&page=1&pageSize=50`,
    undefined,
    { signal },
  );

export const validateReceipt = (id: string, body: ValidateReceiptBodyDto) =>
  request<ReceiptDto>('POST', `/inventory/receipts/${id}/validate`, body);

export const validateDelivery = (id: string, body: ValidateDeliveryBodyDto) =>
  request<DeliveryDto>('POST', `/inventory/deliveries/${id}/validate`, body);

/** Where goods can be put away. */
export const listLocations = (signal?: AbortSignal) =>
  request<PaginatedDto<MasterDto>>('GET', '/inventory/masters?kind=location&page=1&pageSize=100', undefined, {
    signal,
  });

/** Products to pick from, without prices. With `locationId`, only those with free stock there. */
export const searchWarehouseCatalog = (search: string, locationId?: string, signal?: AbortSignal) => {
  const parts = ['limit=20'];
  if (search.trim()) parts.push(`search=${encodeURIComponent(search.trim())}`);
  if (locationId) parts.push(`locationId=${encodeURIComponent(locationId)}`);
  return request<CatalogVariantDto[]>('GET', `/inventory/catalog?${parts.join('&')}`, undefined, { signal });
};

/** Moves stock from one location to another. 409 when there is not enough free stock. */
export const createTransfer = (body: CreateTransferBodyDto) =>
  request<TransferDto>('POST', '/inventory/transfers', body);

export const listTransfers = (signal?: AbortSignal) =>
  request<PaginatedDto<TransferDto>>('GET', '/inventory/transfers?page=1&pageSize=10', undefined, { signal });

const get = <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, { signal });

/** `query` comes from `queryOf`. */
export const listReceipts = (query: string, signal?: AbortSignal) =>
  get<PaginatedDto<ReceiptDto>>(`/inventory/receipts?${query}`, signal);
export const listDeliveries = (query: string, signal?: AbortSignal) =>
  get<PaginatedDto<DeliveryDto>>(`/inventory/deliveries?${query}`, signal);
export const listReturns = (query: string, signal?: AbortSignal) =>
  get<PaginatedDto<StockReturnDto>>(`/inventory/returns?${query}`, signal);

export const movementFilters = (what: 'receipts' | 'deliveries', signal?: AbortSignal) =>
  get<ReturnFiltersDto>(`/inventory/${what}/filters`, signal);
export const returnFilters = (kind: ReturnKind, signal?: AbortSignal) =>
  get<ReturnFiltersDto>(`/inventory/returns/filters?kind=${kind}`, signal);

export const returnOrders = (kind: ReturnKind, search: string, signal?: AbortSignal) =>
  get<ReturnOrderDto[]>(
    `/inventory/returns/orders?kind=${kind}${search ? `&search=${encodeURIComponent(search)}` : ''}`,
    signal,
  );
export const returnable = (kind: ReturnKind, orderId: string, signal?: AbortSignal) =>
  get<ReturnableDto>(`/inventory/returns/returnable?kind=${kind}&orderId=${encodeURIComponent(orderId)}`, signal);

export const createReturn = (body: CreateReturnBodyDto) =>
  request<StockReturnDto>('POST', '/inventory/returns', body);
export const cancelReturn = (id: string) => request<StockReturnDto>('POST', `/inventory/returns/${id}/cancel`);

export const listCutPieces = (query: string, signal?: AbortSignal) =>
  request<PaginatedDto<CutPieceDto>>('GET', `/inventory/cut-pieces?${query}`, undefined, { signal });
export const listCuttableSizes = (signal?: AbortSignal) =>
  request<CuttableSizeDto[]>('GET', '/inventory/cut-pieces/sizes', undefined, { signal });
export const createCutPieces = (body: CreateCutPiecesBodyDto) =>
  request<CutPieceDto[]>('POST', '/inventory/cut-pieces', body);
export const actOnCutPiece = (id: string, action: 'cut' | 'correct' | 'move' | 'remove', body: unknown) =>
  request<CutPieceDto>('POST', `/inventory/cut-pieces/${id}/${action}`, body);
