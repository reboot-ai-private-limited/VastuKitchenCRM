'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {type CatalogVariantDto, type InventoryOptionsDto, type CountStockBodyDto, type CreateDamageBodyDto, type CutPieceDto, type DamagesPageDto, type CreateProductBodyDto, type ListProductsQueryDto, type ProductDto, type StockAtLocationDto, type StockMoveDto, type UpdateProductBodyDto, type UploadTicketDto, type CreatePoBodyDto, type CreateTransferBodyDto, type MarkCuttableBodyDto, type UnmarkCuttableBodyDto, type UnmarkCuttableResultDto, type StockReportDto, type StockReportMovement, type StockReportSort, type RackBoardDto, type StockAnalyticsDto, type StockAnalyticsQueryDto, type TransferDto, type CreateSoBodyDto, type DeliveryDto, type ProjectOrderStatusDto, type DeliveryStatus, type SalesOrderDto, type SoStatus, type OrderSource, type UpdateSoBodyDto, type ValidateDeliveryBodyDto, type PoStatus, type PurchaseOrderDto, type ReceiptDto, type ReceiptStatus, type UpdatePoBodyDto, type ValidateReceiptBodyDto, type AuditEntryDto, type CreateMasterBodyDto, type ListAuditQueryDto, type MasterDto, type MasterKind, type PaginatedDto, type VendorOverviewDto, type UpdateMasterBodyDto, type OffcutPreviewDto} from '@vastu/contracts';
import { api } from './client';

/** What the shared filter bar picks, for receipts, deliveries and returns alike. */
export interface StockListFilters {
  search?: string | undefined;
  partyId?: string | undefined;
  projectId?: string | undefined;
  variantId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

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
  sizeMissing?: boolean;
};

export const PRODUCT_PAGE_SIZES = [25, 50, 100] as const;

export const useProducts = (f: ProductFilters & { pageSize?: number }) =>
  useQuery({
    queryKey: ['inventory', 'products', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<ProductDto>>('/inventory/products', {
        query: {
          page: f.page,
          pageSize: f.pageSize ?? PRODUCT_PAGE_SIZES[0],
          sortOrder: 'asc',
          search: f.search || undefined,
          categoryId: f.categoryId ?? undefined,
          lowOnly: f.lowOnly,
          includeArchived: f.includeArchived,
          sizeMissing: f.sizeMissing || undefined,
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

/** Which Settings switches shape the screens (is "New quotation" offered?). Offered until known. */
export const useInventoryOptions = () =>
  useQuery({
    queryKey: ['inventory', 'options'],
    queryFn: ({ signal }) => api<InventoryOptionsDto>('/inventory/options', { signal }),
    staleTime: 60_000,
  });

export const useCatalogVariants = (search: string, enabled = true, locationId?: string) =>
  useQuery({
    queryKey: ['inventory', 'catalog', search, locationId ?? null],
    enabled,
    queryFn: ({ signal }) =>
      api<CatalogVariantDto[]>('/inventory/catalog', {
        query: { search: search || undefined, limit: 20, locationId },
        signal,
      }),
  });

function useInventoryMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }),
  });
}

export const useUndoCutDamage = () =>
  useInventoryMutation((id: string) => api<CutPieceDto>(`/inventory/cut-pieces/${id}/undo-damage`, { method: 'POST' }));

export const useDamages = (q: { page: number; search: string; from?: string | undefined; to?: string | undefined; productId?: string | undefined }) =>
  useQuery({
    queryKey: ['inventory', 'damages', q],
    queryFn: ({ signal }) =>
      api<DamagesPageDto>('/inventory/damages', {
        query: { page: q.page, pageSize: 30, search: q.search || undefined, from: q.from, to: q.to, productId: q.productId },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useCreateDamage = () =>
  useInventoryMutation((body: CreateDamageBodyDto) => api<{ id: string }>('/inventory/damages', { method: 'POST', body }));

export const useUndoDamage = () =>
  useInventoryMutation((id: string) => api<{ id: string }>(`/inventory/damages/${id}/undo`, { method: 'POST' }));

export const useMarkCuttable = () =>
  useInventoryMutation((body: MarkCuttableBodyDto) =>
    api<{ marked: number }>('/inventory/products/cuttable', { method: 'POST', body }),
  );

export const useUnmarkCuttable = () =>
  useInventoryMutation((body: UnmarkCuttableBodyDto) =>
    api<UnmarkCuttableResultDto>('/inventory/products/not-cuttable', { method: 'POST', body }),
  );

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

export const useReceipt = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['inventory', 'receipt', id], enabled, queryFn: ({ signal }) => api<ReceiptDto>(`/inventory/receipts/${id}`, { signal }) });
export const useDelivery = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['inventory', 'delivery', id], enabled, queryFn: ({ signal }) => api<DeliveryDto>(`/inventory/deliveries/${id}`, { signal }) });

/** Delete a picture that was uploaded in a form but will not be saved. Quiet: a leftover file is not worth an error. */
export const discardProductUpload = (publicId: string) =>
  api<void>('/inventory/products/upload', { method: 'DELETE', query: { publicId } }).catch(() => undefined);

/* ── purchase orders and receipts ───────────────────────────────────────── */

export const usePurchaseOrders = (f: { page: number; status: PoStatus | null; search: string; vendorId?: string; source?: OrderSource | null }) =>
  useQuery({
    queryKey: ['inventory', 'po', 'list', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<PurchaseOrderDto>>('/inventory/purchase-orders', {
        query: { page: f.page, pageSize: 20, status: f.status ?? undefined, search: f.search || undefined, vendorId: f.vendorId, source: f.source ?? undefined },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useVendorOverview = (vendorId: string) =>
  useQuery({
    queryKey: ['inventory', 'vendor', vendorId, 'overview'],
    queryFn: ({ signal }) => api<VendorOverviewDto>(`/inventory/vendors/${vendorId}/overview`, { signal }),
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

export const useReceipts = (f: { page: number; status: ReceiptStatus | null } & StockListFilters) =>
  useQuery({
    queryKey: ['inventory', 'receipts', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<ReceiptDto>>('/inventory/receipts', {
        query: { ...f, pageSize: 20, status: f.status ?? undefined },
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

/* ── sales orders and deliveries ────────────────────────────────────────── */

export const useSalesOrders = (f: { page: number; status: SoStatus | null; search: string; source?: OrderSource | null }) =>
  useQuery({
    queryKey: ['inventory', 'so', 'list', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<SalesOrderDto>>('/inventory/sales-orders', {
        query: { page: f.page, pageSize: 20, status: f.status ?? undefined, search: f.search || undefined, source: f.source ?? undefined },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useSalesOrder = (id: string) =>
  useQuery({
    queryKey: ['inventory', 'so', id],
    enabled: id !== '',
    queryFn: ({ signal }) => api<SalesOrderDto>(`/inventory/sales-orders/${id}`, { signal }),
  });

export const useCreateSo = () =>
  useInventoryMutation((body: CreateSoBodyDto) =>
    api<SalesOrderDto>('/inventory/sales-orders', { method: 'POST', body }),
  );
export const useUpdateSo = () =>
  useInventoryMutation((v: { id: string; body: UpdateSoBodyDto }) =>
    api<SalesOrderDto>(`/inventory/sales-orders/${v.id}`, { method: 'PATCH', body: v.body }),
  );
export const useSoAction = () =>
  useInventoryMutation((v: { id: string; action: 'confirm' | 'cancel' }) =>
    api<SalesOrderDto>(`/inventory/sales-orders/${v.id}/${v.action}`, { method: 'POST' }),
  );

export const useDeliveries = (f: { page: number; status: DeliveryStatus | null } & StockListFilters) =>
  useQuery({
    queryKey: ['inventory', 'deliveries', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<DeliveryDto>>('/inventory/deliveries', {
        query: { ...f, pageSize: 20, status: f.status ?? undefined },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
/** The deliveries of the orders made for one project. A person without access just gets nothing. */
/** A project's orders and how much of each has been delivered, for its to-dos. */
export const useProjectOrderStatus = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: ['inventory', 'deliveries', 'order-status', projectId],
    queryFn: ({ signal }) => api<ProjectOrderStatusDto>(`/inventory/project-orders/${projectId}`, { signal }),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
export const useValidateDelivery = () =>
  useInventoryMutation((v: { id: string; body: ValidateDeliveryBodyDto }) =>
    api<DeliveryDto>(`/inventory/deliveries/${v.id}/validate`, { method: 'POST', body: v.body }),
  );
/** What sheet cuts would leave over if this much went out. Changes nothing. */
export const useOffcutPreview = (id: string, lines: { lineId: string; quantity: number }[]) =>
  useQuery({
    queryKey: ['inventory', 'offcuts', id, lines],
    queryFn: ({ signal }) => api<OffcutPreviewDto[]>(`/inventory/deliveries/${id}/offcuts`, { method: 'POST', body: { lines }, signal }),
    enabled: lines.length > 0,
  });
export const useCancelDelivery = () =>
  useInventoryMutation((id: string) => api<DeliveryDto>(`/inventory/deliveries/${id}/cancel`, { method: 'POST' }));

/* ── stock report and internal transfers ────────────────────────────────── */

export interface ReportFilters {
  /** First day, `YYYY-MM-DD` (one day: `to` is the same). */
  from: string;
  to: string;
  includeDrafts: boolean;
  search: string;
  page: number;
  productId?: string;
  categoryId?: string | undefined;
  sort?: StockReportSort | undefined;
  movement?: StockReportMovement | undefined;
}
export const useStockReport = (f: ReportFilters, enabled = true) =>
  useQuery({
    queryKey: ['inventory', 'report', f],
    enabled: enabled && f.from !== '' && f.to >= f.from,
    queryFn: ({ signal }) =>
      api<StockReportDto>('/inventory/report', {
        query: {
          from: f.from,
          to: f.to,
          includeDrafts: f.includeDrafts ? 'true' : 'false',
          search: f.search || undefined,
          productId: f.productId,
          categoryId: f.categoryId,
          sort: f.sort,
          movement: f.movement,
          page: f.page,
          pageSize: 25,
        },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useTransfers = (page: number) =>
  useQuery({
    queryKey: ['inventory', 'transfers', page],
    queryFn: ({ signal }) =>
      api<PaginatedDto<TransferDto>>('/inventory/transfers', { query: { page, pageSize: 20 }, signal }),
    placeholderData: keepPreviousData,
  });
export const useCreateTransfer = () =>
  useInventoryMutation((body: CreateTransferBodyDto) =>
    api<TransferDto>('/inventory/transfers', { method: 'POST', body }),
  );

export const useRackBoard = () =>
  useQuery({
    queryKey: ['inventory', 'rack-board'],
    queryFn: ({ signal }) => api<RackBoardDto>('/inventory/rack-board', { signal }),
  });

export const useStockAnalytics = (query: StockAnalyticsQueryDto) =>
  useQuery({
    queryKey: ['inventory', 'analytics', query],
    queryFn: ({ signal }) => api<StockAnalyticsDto>('/inventory/analytics', { query, signal }),
    placeholderData: keepPreviousData,
  });
