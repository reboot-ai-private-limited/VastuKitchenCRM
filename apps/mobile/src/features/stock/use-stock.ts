import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  CreateStockItemBodyDto,
  PaginatedDto,
  StockItemDto,
  StockMovementBodyDto,
  UpdateStockItemBodyDto,
} from '@vastu/contracts';
import { useMyPermissions } from '@/features/hr/use-hr';
import {
  createStockItem,
  getStockSummary,
  listStockItems,
  listStockMovements,
  recordStockMovement,
  updateStockItem,
} from '@/lib/api/endpoints/stocks';
import { useSession } from '@/lib/auth/session';
import { stockAccess } from './stock-helpers';

export function useStockAccess() {
  const { user } = useSession();
  const perms = useMyPermissions();
  return {
    ...stockAccess(user?.role, perms.data),
    /** Still finding out: do not tell someone "no access" yet. */
    loading: perms.isLoading,
  };
}

export type StockFilters = {
  search: string;
  category?: string;
  lowOnly: boolean;
  includeArchived: boolean;
};

const keys = {
  all: ['stocks'] as const,
  lists: ['stocks', 'list'] as const,
  item: (id: string) => ['stocks', 'item', id] as const,
  movements: (id: string) => ['stocks', 'movements', id] as const,
};

export const useStockSummary = (enabled: boolean) =>
  useQuery({
    queryKey: ['stocks', 'summary'],
    queryFn: ({ signal }) => getStockSummary(signal),
    enabled,
  });

export const useStockItems = (filters: StockFilters, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: [...keys.lists, filters],
    queryFn: ({ pageParam, signal }) => listStockItems({ ...filters, page: pageParam }, signal),
    initialPageParam: 1,
    placeholderData: keepPreviousData,
    enabled,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (d) => {
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((i) => !seen.has(i.id) && seen.add(i.id));
    },
  });

function cachedItem(qc: QueryClient, id: string): StockItemDto | undefined {
  const lists = qc.getQueriesData<InfiniteData<PaginatedDto<StockItemDto>>>({
    queryKey: keys.lists,
  });
  for (const [, data] of lists) {
    const found = data?.pages.flatMap((p) => p.items).find((i) => i.id === id);
    if (found) return found;
  }
  return undefined;
}

/**
 * One item. The server has no read for a single item, so this looks it up in the list: first by
 * name (one small request), then page by page in case someone has renamed it since.
 */
async function findItem(id: string, name: string | undefined, signal: AbortSignal) {
  const base = { pageSize: 100, includeArchived: true };
  if (name) {
    const hit = (await listStockItems({ ...base, page: 1, search: name }, signal)).items.find(
      (i) => i.id === id,
    );
    if (hit) return hit;
  }
  for (let page = 1; ; page++) {
    const res = await listStockItems({ ...base, page }, signal);
    const hit = res.items.find((i) => i.id === id);
    if (hit) return hit;
    if (page >= res.totalPages) return null;
  }
}

export function useStockItem(id: string, enabled: boolean) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.item(id),
    queryFn: ({ signal }) => {
      const known = qc.getQueryData<StockItemDto | null>(keys.item(id)) ?? cachedItem(qc, id);
      return findItem(id, known?.name, signal);
    },
    initialData: () => cachedItem(qc, id),
    // Shown at once from the list, then checked with the server.
    initialDataUpdatedAt: 0,
    enabled: enabled && !!id,
  });
}

export const useStockMovements = (id: string, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: keys.movements(id),
    queryFn: ({ pageParam, signal }) => listStockMovements(id, pageParam, signal),
    initialPageParam: 1,
    enabled: enabled && !!id,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    select: (d) => {
      const seen = new Set<string>();
      return d.pages.flatMap((p) => p.items).filter((m) => !seen.has(m.id) && seen.add(m.id));
    },
  });

// Writes use networkMode "always": without a connection they fail at once, instead of waiting in
// the queue and being sent later by themselves.

export function useRecordMovement(itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StockMovementBodyDto) => recordStockMovement(itemId, body),
    networkMode: 'always',
    onSuccess: ({ item }) => {
      qc.setQueryData(keys.item(item.id), item);
    },
    // Also after a failure: the balance may have changed, or the save may have gone through.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}

export function useSaveStockItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: UpdateStockItemBodyDto } | { create: CreateStockItemBodyDto }) =>
      'create' in v ? createStockItem(v.create) : updateStockItem(v.id, v.body),
    networkMode: 'always',
    onSuccess: (item) => {
      qc.setQueryData(keys.item(item.id), item);
      void qc.invalidateQueries({ queryKey: keys.all });
    },
  });
}
