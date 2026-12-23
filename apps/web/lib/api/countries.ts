'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  setPhoneCountries,
  type CountryDto,
  type CreateCountryBodyDto,
  type UpdateCountryBodyDto,
} from '@vastu/contracts';
import { api } from './client';

const KEY = ['countries'];

/** Fetches the list and puts it into the shared phone rules every form reads. */
export function useCountries() {
  return useQuery({
    queryKey: KEY,
    queryFn: async ({ signal }) => {
      const list = await api<CountryDto[]>('/countries', { signal });
      setPhoneCountries(list);
      return list;
    },
    staleTime: 5 * 60_000,
  });
}

export function useSaveCountry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { code: string; patch: UpdateCountryBodyDto } | CreateCountryBodyDto) =>
      'patch' in v
        ? api<CountryDto[]>(`/countries/${v.code}`, { method: 'PATCH', body: v.patch })
        : api<CountryDto[]>('/countries', { method: 'POST', body: v }),
    onSuccess: (list) => {
      setPhoneCountries(list);
      qc.setQueryData(KEY, list);
    },
  });
}
