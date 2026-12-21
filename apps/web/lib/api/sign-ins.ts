'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { SignInFilter, SignInKind, SignInPageDto, UserAccessDto } from '@vastu/contracts';
import { api } from './client';

export const useSignIns = (kind: SignInKind, filter: SignInFilter, search: string, page: number) =>
  useQuery({
    queryKey: ['sign-ins', kind, filter, search, page],
    queryFn: ({ signal }) =>
      api<SignInPageDto>('/identity/sign-ins', {
        query: { kind, filter, search: search || undefined, page },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

export const useUserAccess = (userId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['sign-ins', 'user', userId],
    queryFn: ({ signal }) => api<UserAccessDto>(`/identity/sign-ins/${userId}`, { signal }),
    enabled,
    retry: false,
  });
