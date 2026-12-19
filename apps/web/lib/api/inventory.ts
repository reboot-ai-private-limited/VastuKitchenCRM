'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CatalogVariantDto,
  CountStockBodyDto,
  CreateProductBodyDto,
  ListProductsQueryDto,
  ProductDto,
  StockAtLocationDto,
  StockMoveDto,
  UpdateProductBodyDto,
  UploadTicketDto,
  CreatePoBodyDto,
  PoStatus,
  PurchaseOrderDto,
  ReceiptDto,
  ReceiptStatus,
  UpdatePoBodyDto,
  ValidateReceiptBodyDto,
  AuditEntryDto,
  CreateMasterBodyDto,
  ListAuditQueryDto,
  MasterDto,
  MasterKind,
  PaginatedDto,
  UpdateMasterBodyDto,
} from '@vastu/contracts';
import { api } from './client';

/** One kind of master (warehouses, GST …). Small lists, so the first 100 are fetched at once. */
export const useMasters = (
  kind: MasterKind,
  opts: { includeArchived?: boolean; warehouseId?: string; enabled?: boolean } = {},
) =>
  useQuery({
    queryKey: ['inventory', 'masters', kind, opts.includeArchived ?? false, opts.warehouseId ?? null],
    enabled: opts.enabled ?? true,
    queryFn: ({ signal }) =>
      api<PaginatedDto<MasterDto>>('/inventory/masters', {
        query: {
          kind,
          pageSize: 100,
          includeArchived: opts.includeArchived ?? false,
          warehouseId: opts.warehouseId,
        },
        signal,
      }),
    staleTime: 60_000,
  });

export const useCreateMaster = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMasterBodyDto) =>
      api<MasterDto>('/inventory/masters', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', 'masters'] }),
  });
};

export const useUpdateMaster = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: UpdateMasterBodyDto }) =>
      api<MasterDto>(`/inventory/masters/${v.id}`, { method: 'PATCH', body: v.body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', 'masters'] }),
  });
};

export const useAuditLog = (q: Partial<ListAuditQueryDto>) =>
  useQuery({
    queryKey: ['audit', q],
    queryFn: ({ signal }) =>
      api<PaginatedDto<AuditEntryDto>>('/audit', {
        query: { pageSize: 30, ...q } as Record<string, string | number | undefined>,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

/* ── products and stock ─────────────────────────────────────────────────── */



export type ProductFilters = {
  page: number;
  search: string;
  categoryId: string | null;
  lowOnly: boolean;
  includeArchived: boolean;
};

export const PRODUCT_PAGE_SIZE = 20;

export const useProducts = (f: ProductFilters) =>
  useQuery({
    queryKey: ['inventory', 'products', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<ProductDto>>('/inventory/products', {
        query: {
          page: f.page,
          pageSize: PRODUCT_PAGE_SIZE,
          sortOrder: 'asc',
          search: f.search || undefined,
          categoryId: f.categoryId ?? undefined,
          lowOnly: f.lowOnly,
          includeArchived: f.includeArchived,
        } satisfies Partial<ListProductsQueryDto> as Record<string, string | number | boolean | undefined>,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useProduct = (id: string) =>
  useQuery({
    queryKey: ['inventory', 'product', id],
    queryFn: ({ signal }) => api<ProductDto>(`/inventory/products/${id}`, { signal }),
  });

export const useProductStock = (id: string) =>
  useQuery({
    queryKey: ['inventory', 'product', id, 'stock'],
    queryFn: ({ signal }) => api<StockAtLocationDto[]>(`/inventory/products/${id}/stock`, { signal }),
  });

export const useProductMoves = (id: string, page: number) =>
  useQuery({
    queryKey: ['inventory', 'product', id, 'moves', page],
    queryFn: ({ signal }) =>
      api<PaginatedDto<StockMoveDto>>(`/inventory/products/${id}/moves`, {
        query: { page, pageSize: 20 },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useCatalogVariants = (search: string, enabled = true) =>
  useQuery({
    queryKey: ['inventory', 'catalog', search],
    enabled,
    queryFn: ({ signal }) =>
      api<CatalogVariantDto[]>('/inventory/catalog', { query: { search: search || undefined, limit: 20 }, signal }),
  });

function useInventoryMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }),
  });
}

export const useCreateProduct = () =>
  useInventoryMutation((body: CreateProductBodyDto) =>
    api<ProductDto>('/inventory/products', { method: 'POST', body }),
  );

export const useUpdateProduct = () =>
  useInventoryMutation((v: { id: string; body: UpdateProductBodyDto }) =>
    api<ProductDto>(`/inventory/products/${v.id}`, { method: 'PATCH', body: v.body }),
  );

export const useCountStock = () =>
  useInventoryMutation((body: CountStockBodyDto) =>
    api<StockMoveDto | null>('/inventory/stock/count', { method: 'POST', body }),
  );

export const fetchProductUploadTicket = () =>
  api<UploadTicketDto>('/inventory/products/upload-ticket', { method: 'POST' });

/* ── purchase orders and receipts ───────────────────────────────────────── */

export const usePurchaseOrders = (f: { page: number; status: PoStatus | null; search: string }) =>
  useQuery({
    queryKey: ['inventory', 'po', 'list', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<PurchaseOrderDto>>('/inventory/purchase-orders', {
        query: { page: f.page, pageSize: 20, status: f.status ?? undefined, search: f.search || undefined },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const usePurchaseOrder = (id: string) =>
  useQuery({
    queryKey: ['inventory', 'po', id],
    enabled: id !== '',
    queryFn: ({ signal }) => api<PurchaseOrderDto>(`/inventory/purchase-orders/${id}`, { signal }),
  });

export const useCreatePo = () =>
  useInventoryMutation((body: CreatePoBodyDto) =>
    api<PurchaseOrderDto>('/inventory/purchase-orders', { method: 'POST', body }),
  );
export const useUpdatePo = () =>
  useInventoryMutation((v: { id: string; body: UpdatePoBodyDto }) =>
    api<PurchaseOrderDto>(`/inventory/purchase-orders/${v.id}`, { method: 'PATCH', body: v.body }),
  );
export const usePoAction = () =>
  useInventoryMutation((v: { id: string; action: 'confirm' | 'cancel' }) =>
    api<PurchaseOrderDto>(`/inventory/purchase-orders/${v.id}/${v.action}`, { method: 'POST' }),
  );

export const useReceipts = (f: { page: number; status: ReceiptStatus | null }) =>
  useQuery({
    queryKey: ['inventory', 'receipts', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<ReceiptDto>>('/inventory/receipts', {
        query: { page: f.page, pageSize: 20, status: f.status ?? undefined },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useValidateReceipt = () =>
  useInventoryMutation((v: { id: string; body: ValidateReceiptBodyDto }) =>
    api<ReceiptDto>(`/inventory/receipts/${v.id}/validate`, { method: 'POST', body: v.body }),
  );
export const useCancelReceipt = () =>
  useInventoryMutation((id: string) => api<ReceiptDto>(`/inventory/receipts/${id}/cancel`, { method: 'POST' }));
