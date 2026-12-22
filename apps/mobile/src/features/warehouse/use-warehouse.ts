import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ValidateDeliveryBodyDto, ValidateReceiptBodyDto } from '@vastu/contracts';
import {
  createTransfer,
  listLocations,
  searchWarehouseCatalog,
  listProjectDeliveries,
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

export const useProjectDeliveries = (projectId: string) =>
  useQuery({
    queryKey: [...KEY, 'project', projectId],
    queryFn: ({ signal }) => listProjectDeliveries(projectId, signal),
    retry: false,
    staleTime: 30_000,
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
