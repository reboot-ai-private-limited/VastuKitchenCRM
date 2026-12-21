import type {
  DeliveryDto,
  MasterDto,
  PaginatedDto,
  ReceiptDto,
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
