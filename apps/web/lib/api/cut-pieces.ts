import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateCutPiecesBodyDto,
  CutPieceDto,
  CutPieceStatus,
  CuttableSizeDto,
  PaginatedDto,
} from '@vastu/contracts';
import { useCanEdit } from './access';
import { api } from './client';

export interface CutPieceFilters {
  page: number;
  status?: CutPieceStatus | undefined;
  variantId?: string | undefined;
  minLength?: number | undefined;
  search?: string | undefined;
}

export const useCutPieces = (f: CutPieceFilters) =>
  useQuery({
    queryKey: ['inventory', 'cut-pieces', f],
    queryFn: ({ signal }) =>
      api<PaginatedDto<CutPieceDto>>('/inventory/cut-pieces', { query: { ...f, pageSize: 20 }, signal }),
    placeholderData: keepPreviousData,
  });

export const useCuttableSizes = () =>
  useQuery({
    queryKey: ['inventory', 'cut-pieces', 'sizes'],
    queryFn: ({ signal }) => api<CuttableSizeDto[]>('/inventory/cut-pieces/sizes', { signal }),
  });

/** Stocks or Warehouse may change pieces. */
export function useMayChangePieces(): boolean {
  const stocks = useCanEdit('stocks');
  const warehouse = useCanEdit('warehouse');
  return stocks || warehouse;
}

function usePieceMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory'] }) });
}
export const useCreateCutPieces = () =>
  usePieceMutation((body: CreateCutPiecesBodyDto) =>
    api<CutPieceDto[]>('/inventory/cut-pieces', { method: 'POST', body }),
  );
export const useCutPieceAction = () =>
  usePieceMutation((v: { id: string; action: 'use' | 'remove' | 'move' | 'undo'; body?: unknown }) =>
    api<CutPieceDto>(`/inventory/cut-pieces/${v.id}/${v.action}`, { method: 'POST', body: v.body }),
  );
