'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DepartmentDto, SaveDepartmentBodyDto } from '@vastu/contracts';
import { api } from './client';

const DEPARTMENTS = ['hr', 'departments'] as const;

export const useDepartments = () =>
  useQuery({ queryKey: DEPARTMENTS, queryFn: ({ signal }) => api<DepartmentDto[]>('/hr/departments', { signal }) });

export function useSaveDepartment(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveDepartmentBodyDto) =>
      api<DepartmentDto>(id ? `/hr/departments/${id}` : '/hr/departments', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: DEPARTMENTS }),
  });
}

export function useDeleteDepartment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<null>(`/hr/departments/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: DEPARTMENTS }),
  });
}
