import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateReturnBodyDto,
  PaginatedDto,
  ReturnKind,
  ValidateDeliveryBodyDto,
  ValidateReceiptBodyDto,
} from '@vastu/contracts';
import {
  actOnCutPiece,
  cancelReturn,
  createCutPieces,
  getProjectOrderStatus,
  listCutPieces,
  listCutRacks,
  createReturn,
  createTransfer,
  movementFilters,
  returnable,
  returnFilters,
  returnOrders,
  listLocations,
  searchWarehouseCatalog,
  listReadyDeliveries,
  listReadyReceipts,
  validateDelivery,
  validateReceipt,
} from '@/lib/api/endpoints/warehouse';

const KEY = ['warehouse'] as const;

export const useReadyReceipts = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'receipts'],
    queryFn: ({ signal }) => listReadyReceipts(signal),
    enabled,
    refetchInterval: 60_000,
  });

export const useReadyDeliveries = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'deliveries'],
    queryFn: ({ signal }) => listReadyDeliveries(signal),
    enabled,
    refetchInterval: 60_000,
  });


export const useLocations = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'locations'],
    queryFn: ({ signal }) => listLocations(signal),
    select: (page) => page.items.filter((l) => !l.archived && l.locationType === 'INTERNAL'),
    enabled,
    staleTime: 10 * 60_000,
  });

/** Stock changed: the lists, and the Stock screens that show the same goods. */
function useRefreshed() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: KEY });
    void qc.invalidateQueries({ queryKey: ['stocks'] });
  };
}

export function useValidateReceipt(id: string) {
  const refresh = useRefreshed();
  return useMutation({
    mutationFn: (body: ValidateReceiptBodyDto) => validateReceipt(id, body),
    onSuccess: refresh,
  });
}

export function useValidateDelivery(id: string) {
  const refresh = useRefreshed();
  return useMutation({
    mutationFn: (body: ValidateDeliveryBodyDto) => validateDelivery(id, body),
    onSuccess: refresh,
  });
}

export const useWarehouseCatalog = (search: string, locationId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'catalog', search, locationId],
    queryFn: ({ signal }) => searchWarehouseCatalog(search, locationId, signal),
    enabled,
  });

export function useCreateTransfer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTransfer,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ['stock'] });
    },
  });
}

const PAGE_SIZE = 20;

/** A filtered list, a page at a time. `query` is everything but the page. */
export function usePagedList<T>(
  name: 'receipts' | 'deliveries' | 'returns' | 'cut-pieces',
  query: string,
  fetch: (query: string, signal?: AbortSignal) => Promise<PaginatedDto<T>>,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: [...KEY, 'list', name, query],
    enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => fetch(`${query}&page=${pageParam}&pageSize=${PAGE_SIZE}`, signal),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}

export const useFilterChoices = (from: 'receipts' | 'deliveries' | ReturnKind, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'choices', from],
    enabled,
    queryFn: ({ signal }) =>
      from === 'receipts' || from === 'deliveries' ? movementFilters(from, signal) : returnFilters(from, signal),
  });

export const useReturnOrders = (kind: ReturnKind, search: string, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'return-orders', kind, search],
    enabled,
    queryFn: ({ signal }) => returnOrders(kind, search, signal),
  });

export const useReturnable = (kind: ReturnKind, orderId: string | null) =>
  useQuery({
    queryKey: [...KEY, 'returnable', kind, orderId],
    enabled: !!orderId,
    queryFn: ({ signal }) => returnable(kind, orderId!, signal),
    staleTime: 0,
  });

export function useCreateReturn() {
  const refresh = useRefreshed();
  return useMutation({ mutationFn: (body: CreateReturnBodyDto) => createReturn(body), onSuccess: refresh });
}

export function useCancelReturn() {
  const refresh = useRefreshed();
  return useMutation({ mutationFn: cancelReturn, onSuccess: refresh });
}

export const useCutRacks = (variantId: string) =>
  useQuery({ queryKey: [...KEY, 'cut-racks', variantId], queryFn: ({ signal }) => listCutRacks(variantId, signal) });

/** Leftover pieces of one product that can be cut further. */
export const useFreePieces = (variantId: string) =>
  useQuery({
    queryKey: [...KEY, 'free-pieces', variantId],
    queryFn: ({ signal }) => listCutPieces(`status=AVAILABLE&variantId=${encodeURIComponent(variantId)}&page=1&pageSize=50`, signal),
  });

export function useCreateCutPieces() {
  const refresh = useRefreshed();
  return useMutation({ mutationFn: createCutPieces, onSuccess: refresh });
}

export function useCutPieceAction() {
  const refresh = useRefreshed();
  return useMutation({
    mutationFn: (v: { id: string; action: 'cut' | 'correct' | 'move' | 'remove'; body: unknown }) =>
      actOnCutPiece(v.id, v.action, v.body),
    onSuccess: refresh,
  });
}

export const useProjectOrderStatus = (projectId: string) =>
  useQuery({
    queryKey: [...KEY, 'order-status', projectId],
    queryFn: ({ signal }) => getProjectOrderStatus(projectId, signal),
    retry: false,
  });
