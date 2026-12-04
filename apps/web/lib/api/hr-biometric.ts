'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssignDeviceBodyDto,
  BiometricDeviceDto,
  BiometricProviderDto,
  EmployeeBiometricDto,
  EnrolResultDto,
  PunchSyncDto,
  SyncPunchesBodyDto,
  SaveWorkLocationBodyDto,
  SetEmployeeBiometricBodyDto,
  SyncDevicesResultDto,
  WorkLocationDto,
} from '@vastu/contracts';
import { api } from './client';

const LOCATIONS = ['hr', 'locations'] as const;
const DEVICES = ['hr', 'biometric', 'devices'] as const;

export const useLocations = () =>
  useQuery({ queryKey: LOCATIONS, queryFn: ({ signal }) => api<WorkLocationDto[]>('/hr/locations', { signal }) });

export function useSaveLocation(id: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveWorkLocationBodyDto) =>
      api<WorkLocationDto>(id ? `/hr/locations/${id}` : '/hr/locations', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: LOCATIONS }),
  });
}

export const useBiometricStatus = () =>
  useQuery({
    queryKey: ['hr', 'biometric', 'status'],
    queryFn: ({ signal }) => api<BiometricProviderDto>('/hr/biometric/status', { signal }),
  });

export const useDevices = () =>
  useQuery({ queryKey: DEVICES, queryFn: ({ signal }) => api<BiometricDeviceDto[]>('/hr/biometric/devices', { signal }) });

export function useSyncDevices() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<SyncDevicesResultDto>('/hr/biometric/devices/sync', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: DEVICES });
      void qc.invalidateQueries({ queryKey: LOCATIONS });
    },
  });
}

export function usePlaceDevice(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssignDeviceBodyDto) => api<BiometricDeviceDto>(`/hr/biometric/devices/${id}`, { method: 'PUT', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: DEVICES });
      void qc.invalidateQueries({ queryKey: LOCATIONS });
    },
  });
}

const personKey = (userId: string) => ['hr', 'biometric', 'person', userId] as const;

export const useEmployeeBiometric = (userId: string) =>
  useQuery({
    queryKey: personKey(userId),
    queryFn: ({ signal }) => api<EmployeeBiometricDto>(`/hr/employees/${userId}/biometric`, { signal }),
  });

export function useSetEmployeeBiometric(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SetEmployeeBiometricBodyDto) =>
      api<EmployeeBiometricDto>(`/hr/employees/${userId}/biometric`, { method: 'PUT', body }),
    onSuccess: (d) => {
      qc.setQueryData(personKey(userId), d);
      void qc.invalidateQueries({ queryKey: LOCATIONS });
    },
  });
}

export function useEnrol(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deviceId: string) =>
      api<EnrolResultDto>(`/hr/employees/${userId}/biometric/enrol`, { method: 'POST', body: { deviceId } }),
    onSuccess: (r) => {
      qc.setQueryData(personKey(userId), r.biometric);
      void qc.invalidateQueries({ queryKey: DEVICES });
    },
  });
}

export const useLastPunchSync = () =>
  useQuery({
    queryKey: ['hr', 'biometric', 'punches', 'last'],
    queryFn: ({ signal }) => api<PunchSyncDto | null>('/hr/biometric/punches/last', { signal }),
  });

/** Imports punches into attendance, so every attendance view refreshes. */
export function useSyncPunches() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SyncPunchesBodyDto) => api<PunchSyncDto>('/hr/biometric/punches/sync', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}
