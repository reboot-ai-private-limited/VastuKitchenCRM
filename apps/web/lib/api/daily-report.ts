'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import type { DailyReportPreviewDto } from '@vastu/contracts';
import { api } from './client';

export const useDailyReportPreview = () =>
  useQuery({
    queryKey: ['daily-report', 'preview'],
    queryFn: ({ signal }) => api<DailyReportPreviewDto>('/daily-report/preview', { signal }),
  });

export const useSendDailyReportTest = () =>
  useMutation({ mutationFn: () => api('/daily-report/test', { method: 'POST' }) });
