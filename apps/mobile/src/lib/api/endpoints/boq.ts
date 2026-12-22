import type { BoqDto, CatalogVariantDto, SaveBoqBodyDto } from '@vastu/contracts';
import { request } from '@/lib/api/client';

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/boq`;

export const getBoq = (projectId: string, signal?: AbortSignal) =>
  request<BoqDto>('GET', base(projectId), undefined, { signal });

export const saveBoq = (projectId: string, body: SaveBoqBodyDto) => request<BoqDto>('PUT', base(projectId), body);

export const searchBoqProducts = (projectId: string, search: string, signal?: AbortSignal) =>
  request<CatalogVariantDto[]>(
    'GET',
    `${base(projectId)}/products?limit=15${search ? `&search=${encodeURIComponent(search)}` : ''}`,
    undefined,
    { signal },
  );
