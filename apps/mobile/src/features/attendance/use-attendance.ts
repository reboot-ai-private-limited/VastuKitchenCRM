import * as Haptics from 'expo-haptics';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SetDayBodyDto } from '@vastu/contracts';
import {
  getAttendanceBoard,
  getAttendanceRange,
  getMyAttendanceMonth,
  getUserAttendanceMonth,
  removeAttendanceDay,
  setAttendanceDay,
} from '@/lib/api/endpoints/attendance';
import { session } from '@/lib/auth/session';
import { businessDate, businessMonth } from '@/lib/format';
import { enqueueOutbox, usePendingOutbox, type AttendancePayload } from '@/offline';
import { getLocationFix, LocationUnavailableError } from './use-location-fix';

export const useMyAttendanceMonth = (month = businessMonth(), enabled = true) =>
  useQuery({
    queryKey: ['attendance', 'me', month],
    queryFn: ({ signal }) => getMyAttendanceMonth(month, signal),
    enabled,
  });

export const useUserAttendanceMonth = (userId: string, month = businessMonth()) =>
  useQuery({
    queryKey: ['attendance', 'user', userId, month],
    queryFn: ({ signal }) => getUserAttendanceMonth(userId, month, signal),
    enabled: !!userId,
  });

export const useAttendanceBoard = (date: string) =>
  useQuery({
    queryKey: ['attendance', 'board', date],
    queryFn: ({ signal }) => getAttendanceBoard(date, signal),
    refetchInterval: 60_000,
  });

export const useAttendanceRange = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: ['attendance', 'range', from, to],
    queryFn: ({ signal }) => getAttendanceRange(from, to, signal),
    enabled: enabled && !!from && !!to && from <= to,
  });

export function useSetAttendanceDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, date, ...body }: SetDayBodyDto & { userId: string; date: string }) =>
      setAttendanceDay(userId, date, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export function useRemoveAttendanceDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, date }: { userId: string; date: string }) =>
      removeAttendanceDay(userId, date),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

export type PunchInput = { kind: 'in' | 'out'; manual?: boolean };

/**
 * Check in / out: one GPS fix on tap, then the action goes through the offline outbox (sent now
 * if online, otherwise when the connection returns). With no fix and `manual` unset it throws
 * LocationUnavailableError so the card can offer "without location".
 */
export function usePunchAttendance() {
  return useMutation({
    mutationFn: async ({ kind, manual }: PunchInput) => {
      let payload: AttendancePayload = {};
      if (!manual) {
        const fix = await getLocationFix();
        if (!fix.ok) throw new LocationUnavailableError(fix.reason, fix.canAskAgain);
        payload = { location: fix.location };
      }
      return enqueueOutbox({
        type: kind === 'in' ? 'attendance.checkin' : 'attendance.checkout',
        entityKey: `attendance:${session.getState().user?.id ?? 'me'}`,
        payload,
      });
    },
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    },
  });
}

/** Unsent check-in / check-out for today's IST date, for the "Pending sync" view of the card. */
export function usePendingPunches() {
  const today = businessDate();
  const pending = usePendingOutbox(
    (i) => i.type.startsWith('attendance.') && businessDate(new Date(i.capturedAt)) === today,
  );
  return {
    pendingIn: pending.find((i) => i.type === 'attendance.checkin') ?? null,
    pendingOut: pending.find((i) => i.type === 'attendance.checkout') ?? null,
  };
}
