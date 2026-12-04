'use client';

import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/common/error-state';
import { PageBody } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLedgerMonth } from '@/lib/api/hr-attendance';
import { attendanceHref, currentMonth, monthLabel, shiftMonth } from '@/lib/hr';

const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Everyone's month in one table: the day ledger summed up. This is exactly what payroll reads —
 * weekly offs and holidays are paid; absent days, half days and unpaid leave are loss of pay.
 */
export function LedgerMonth({ month }: { month: string }) {
  const router = useRouter();
  const q = useLedgerMonth(month);
  const now = currentMonth();
  const go = (m: string) => router.replace(`/hr/attendance?summary=${m}`, { scroll: false });

  return (
    <PageBody>
      <div>
        <Link
          href="/hr/attendance"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Attendance board
        </Link>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Month summary</h1>
            <p className="text-muted-foreground text-sm">
              Paid days and loss of pay, as payroll will see them.
            </p>
          </div>
          <div className="bg-card shadow-card inline-flex items-center rounded-lg border p-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous month"
              onClick={() => go(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <span className="min-w-32 text-center text-sm font-medium">{monthLabel(month)}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next month"
              disabled={month >= now}
              onClick={() => go(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Working days</TableHead>
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Half days</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Holidays</TableHead>
                <TableHead className="text-right">Late</TableHead>
                <TableHead className="text-right">Loss of pay</TableHead>
                <TableHead className="text-right">Paid days</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.rows.map((r) => (
                <TableRow key={r.userId}>
                  <TableCell>
                    <Link
                      className="font-medium hover:underline"
                      href={attendanceHref({ userId: r.userId, month })}
                    >
                      {r.name}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular text-right">{r.summary.workingDays}</TableCell>
                  <TableCell className="tabular text-right">{r.summary.present}</TableCell>
                  <TableCell className="tabular text-right">{r.summary.halfDays || '—'}</TableCell>
                  <TableCell className="tabular text-right">{r.summary.absent || '—'}</TableCell>
                  <TableCell className="tabular text-right">{r.summary.holidays || '—'}</TableCell>
                  <TableCell className="tabular text-right">{r.summary.late || '—'}</TableCell>
                  <TableCell
                    className={`tabular text-right ${r.summary.lopDays ? 'text-danger font-medium' : ''}`}
                  >
                    {days(r.summary.lopDays) === '0' ? '—' : days(r.summary.lopDays)}
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold">
                    {days(r.summary.paidDays)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {month === now && (
            <p className="text-muted-foreground border-t px-4 py-2 text-xs">
              This month is still running: days from today on are not counted yet.
            </p>
          )}
        </div>
      )}
    </PageBody>
  );
}
