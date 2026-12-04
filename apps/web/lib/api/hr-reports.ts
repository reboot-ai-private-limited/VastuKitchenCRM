'use client';

import { useQuery } from '@tanstack/react-query';
import type { EmployeeRegisterDto } from '@vastu/contracts';
import { api } from './client';

export const useEmployeeRegister = (enabled = true) =>
  useQuery({
    queryKey: ['hr', 'reports', 'employee-register'],
    queryFn: ({ signal }) => api<EmployeeRegisterDto>('/hr/reports/employee-register', { signal }),
    enabled,
  });
