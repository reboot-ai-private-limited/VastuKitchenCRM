'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { currentMonth } from '@/lib/hr';
import { cn } from '@/lib/utils';

/** Attendance for HR is four screens: the day, the month, corrections, and the machines. */
export function AttendanceTabs() {
  const path = usePathname();
  const params = useSearchParams();
  const current = path.endsWith('/device-logs')
    ? 'logs'
    : params.get('tab') === 'corrections'
      ? 'corrections'
      : params.get('summary')
        ? 'monthly'
        : 'daily';
  const tabs = [
    { id: 'daily', label: 'Daily', href: '/hr/attendance' },
    { id: 'monthly', label: 'Monthly', href: `/hr/attendance?summary=${currentMonth()}` },
    { id: 'corrections', label: 'Corrections', href: '/hr/attendance?tab=corrections' },
    { id: 'logs', label: 'Device logs', href: '/hr/attendance/device-logs' },
  ];
  return (
    <nav aria-label="Attendance" className="flex gap-1 border-b">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-sm transition-colors',
            t.id === current
              ? 'border-primary text-foreground font-semibold'
              : 'text-muted-foreground hover:text-foreground border-transparent',
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
