'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_PRODUCT_TYPES,
  productTypeLabel,
  type ProductTypeDto,
  type UpdateProductTypeBodyDto,
} from '@vastu/contracts';
import { useCallback, useMemo } from 'react';
import { api } from './client';

const KEY = ['product-types'];
const FALLBACK: ProductTypeDto[] = DEFAULT_PRODUCT_TYPES.map((t) => ({ ...t, archived: false }));

/** The Admin's product types. `label` works for any key, archived ones included. */
export function useProductTypes() {
  const q = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => api<ProductTypeDto[]>('/product-types', { signal }),
    staleTime: 5 * 60_000,
  });
  const types = q.data ?? FALLBACK;
  const label = useCallback((key: string) => productTypeLabel(key, types), [types]);
  /** What can be picked: the live ones, plus any archived one already chosen. */
  const options = useCallback(
    (chosen: readonly string[] = []) => types.filter((t) => !t.archived || chosen.includes(t.key)),
    [types],
  );
  return useMemo(() => ({ types, label, options, query: q }), [types, label, options, q]);
}

export function useSaveProductType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; patch: UpdateProductTypeBodyDto } | { name: string }) =>
      'key' in v
        ? api<ProductTypeDto[]>(`/product-types/${v.key}`, { method: 'PATCH', body: v.patch })
        : api<ProductTypeDto[]>('/product-types', { method: 'POST', body: { name: v.name } }),
    onSuccess: (types) => qc.setQueryData(KEY, types),
  });
}
