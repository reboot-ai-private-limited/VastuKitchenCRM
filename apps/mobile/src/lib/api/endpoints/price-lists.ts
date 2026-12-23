import type { PriceListDto, ProductTypeDto, QuoteChoiceDto } from '@vastu/contracts';
import { request } from '@/lib/api/client';

/** Cubicle price lists and line choices (edited on the web). */
export const getPriceLists = (signal?: AbortSignal) =>
  request<{ lists: PriceListDto[]; choices: QuoteChoiceDto[] }>('GET', '/price-lists', undefined, {
    ...(signal ? { signal } : {}),
  });

export const getProductTypes = (signal?: AbortSignal) =>
  request<ProductTypeDto[]>('GET', '/product-types', undefined, {
    ...(signal ? { signal } : {}),
  });
