'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssignDeviceBodyDto,
  BiometricDeviceDto,
  BiometricProviderDto,
  DevicePeopleDto,
  LinkBiometricBodyDto,
  LinkBiometricResultDto,
  ProviderPersonDto,
  EmployeeBiometricDto,
  EnrolResultDto,
  PunchPushDto,
  PunchSyncDto,
  WriteBackDto,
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

export function useDeleteLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<null>(`/hr/locations/${id}`, { method: 'DELETE' }),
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

export function usePlaceDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: AssignDeviceBodyDto & { id: string }) =>
      api<BiometricDeviceDto>(`/hr/biometric/devices/${id}`, { method: 'PUT', body }),
    onSettled: () => {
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

export const useProviderPeople = (enabled = true) =>
  useQuery({
    queryKey: ['hr', 'biometric', 'people'],
    queryFn: ({ signal }) => api<ProviderPersonDto[]>('/hr/biometric/people', { signal }),
    enabled,
  });

export const useDevicePeople = (deviceId: string, date: string) =>
  useQuery({
    queryKey: ['hr', 'biometric', 'device-people', deviceId, date],
    queryFn: ({ signal }) =>
      api<DevicePeopleDto>(`/hr/biometric/devices/${deviceId}/people`, { query: { date }, signal }),
  });

/** Linking also imports their punches, so every HR view refreshes. */
export function useLinkBiometric() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, ...body }: LinkBiometricBodyDto & { userId: string }) =>
      api<LinkBiometricResultDto>(`/hr/employees/${userId}/biometric/link`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

export function useUnlinkBiometric() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<EmployeeBiometricDto>(`/hr/employees/${userId}/biometric/link`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr'] }),
  });
}

/** What to say after linking. */
export const linkedMessage = (r: LinkBiometricResultDto) =>
  r.imported === null
    ? 'Linked. Their punches will come in with the next import.'
    : `Linked. ${r.imported} day${r.imported === 1 ? '' : 's'} of punches brought into attendance.`;

export const usePunchPushes = () =>
  useQuery({
    queryKey: ['hr', 'biometric', 'pushes'],
    queryFn: ({ signal }) => api<PunchPushDto[]>('/hr/biometric/pushes', { signal }),
  });

export function useRetryPush() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, date }: { userId: string; date: string }) =>
      api<PunchPushDto[]>(`/hr/biometric/pushes/${userId}/${date}/retry`, { method: 'POST' }),
    onSuccess: (d) => qc.setQueryData(['hr', 'biometric', 'pushes'], d),
  });
}

export const useWriteBack = (userId: string) =>
  useQuery({
    queryKey: ['hr', 'biometric', 'write-back', userId],
    queryFn: ({ signal }) => api<WriteBackDto>(`/hr/employees/${userId}/biometric/write-back`, { signal }),
  });
