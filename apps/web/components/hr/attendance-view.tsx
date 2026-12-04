'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { useMyPermissions } from '@/lib/api/access';
import { useAuth } from '@/lib/auth';
import { businessDate } from '@/lib/format';
import {
  clampToToday,
  currentMonth,
  isDateString,
  isFutureMonth,
  isMonth,
  parseRange,
} from '@/lib/hr';
import { AttendanceBoard } from './attendance-board';
import { AttendanceRange } from './attendance-range';
import { AttendanceMonth } from './attendance-month';
import { CorrectionsInbox } from './attendance/corrections';
import { AttendanceTabs } from './attendance/attendance-tabs';
import { CorrectionsScreen } from './attendance/corrections-screen';
import { LedgerMonth } from './attendance/ledger-month';

/**
 * `/hr/attendance` is three screens in one route, decided by role and the URL:
 * - Admin/HR, no `userId`: the day board (`?date=YYYY-MM-DD`), or everyone over a range (`?from=&to=`)
 * - Admin/HR with `?userId=…&month=YYYY-MM`: that person's month, with corrections
 * - everyone else on attendance: their own month, read-only (`?month=`)
 */
export function AttendanceView() {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const params = useSearchParams();
  const admin =
    user?.role === 'ADMIN' ||
    (perms.data ? perms.data.attendance.level === 'EDIT' : user?.role === 'HR');
  const view = useMemo(() => {
    const m = params.get('month');
    const month = isMonth(m) && !isFutureMonth(m) ? m : currentMonth();
    const d = params.get('date');
    return {
      month,
      date: isDateString(d) ? clampToToday(d) : businessDate(),
      userId: params.get('userId'),
      range: parseRange(params.get('from'), params.get('to')),
      summary:
        isMonth(params.get('summary')) && !isFutureMonth(params.get('summary')!)
          ? params.get('summary')
          : null,
    };
  }, [params]);

  if (!user) return null;
  // Corrections waiting for the viewer (team leads and HR) sit on top of whatever they see.
  const inbox = <CorrectionsInbox />;
  if (!admin)
    return (
      <div className="space-y-5">
        {user.isLead && inbox}
        <AttendanceMonth
          userId={null}
          month={view.month}
          canEdit={false}
          canRequest={user.attendanceType !== null}
          showAppHint={user.attendanceType === 'GPS'}
        />
      </div>
    );
  // A person's own month and a range are drill-downs: no tab bar over them.
  if (view.userId)
    return <AttendanceMonth userId={view.userId} month={view.month} canEdit showAppHint={false} />;
  if (view.range) return <AttendanceRange from={view.range.from} to={view.range.to} />;
  return (
    <div className="space-y-5">
      <AttendanceTabs />
      {view.summary ? (
        <LedgerMonth month={view.summary} />
      ) : params.get('tab') === 'corrections' ? (
        <CorrectionsScreen />
      ) : (
        <>
          {inbox}
          <AttendanceBoard date={view.date} />
        </>
      )}
    </div>
  );
}
