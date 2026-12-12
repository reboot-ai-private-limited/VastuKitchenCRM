'use client';

import type { AttendanceDayDto, BoardLedgerDto } from '@vastu/contracts';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { StatusBadge } from '@/components/common/status-badge';
import { ListRow, Panel } from './ui/primitives';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useBoard, useSimulateAttendance } from '@/lib/api/hr';
import { addDays, businessDate, formatDay, formatTime } from '@/lib/format';
import { ATTENDANCE_LABEL, attendanceHref, rangePresets } from '@/lib/hr';
import { DayRangeSwitch } from './day-range-switch';
import { hm } from '@/lib/hr-salary';
import { cn } from '@/lib/utils';
import { CorrectDayDialog, RemoveDayDialog } from './correct-day-dialog';
import { EditDayDialog } from './edit-day-dialog';

const LEDGER_LABEL: Record<string, string> = {
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  ABSENT: 'Absent',
  LEAVE: 'Leave',
  WEEKLY_OFF: 'Weekly off',
  HOLIDAY: 'Holiday',
  FUTURE: '—',
};

const DEMO = process.env.NEXT_PUBLIC_DEMO === '1';

type Action = {
  kind: 'correct' | 'remove' | 'edit';
  userId: string;
  name: string;
  day: AttendanceDayDto;
  ledger?: BoardLedgerDto | null;
} | null;

export function AttendanceBoard({ date }: { date: string }) {
  const router = useRouter();
  const today = businessDate();
  const q = useBoard(date);
  const simulate = useSimulateAttendance();
  const [action, setAction] = useState<Action>(null);
  const data = q.data;
  const go = (d: string) =>
    router.replace(attendanceHref({ date: d === today ? undefined : d }), { scroll: false });

  return (
    <PageBody>
      <PageHeader
        title="Attendance"
        description={
          data ? formatDay(data.date) + (data.date === today ? ' (today)' : '') : undefined
        }
        actions={
          <>
            {DEMO && (
              <Button
                variant="outline"
                disabled={simulate.isPending}
                title="Fills the last 14 days with believable attendance. Never overwrites an existing day."
                onClick={() =>
                  simulate.mutate(14, {
                    onSuccess: (r) =>
                      toast.success(
                        `Demo attendance: ${r.created} added, ${r.skipped} already there`,
                      ),
                    onError: (e) =>
                      toast.error(
                        e instanceof ApiError ? e.message : 'Couldn’t generate demo attendance.',
                      ),
                  })
                }
              >
                {simulate.isPending ? 'Generating…' : 'Generate demo attendance'}
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <DayRangeSwitch
          mode="day"
          rangeHref={attendanceHref({ from: rangePresets(today)[0]!.from, to: today })}
          dayHref={attendanceHref({})}
        />
        <div className="bg-card shadow-card inline-flex items-center rounded-lg border p-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous day"
            onClick={() => go(addDays(date, -1))}
          >
            <ChevronLeft />
          </Button>
          <Input
            type="date"
            aria-label="Date"
            value={date}
            max={today}
            className="h-7 w-40 border-0 bg-transparent shadow-none"
            onChange={(e) => e.target.value && go(e.target.value > today ? today : e.target.value)}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next day"
            disabled={date >= today}
            onClick={() => go(addDays(date, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        {date !== today && (
          <Button variant="ghost" onClick={() => go(today)}>
            Today
          </Button>
        )}
      </div>

      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6" aria-label="Day summary">
          <StatCard label="Present" value={data.counts.present} />
          <StatCard label="Absent" value={data.counts.absent} />
          <StatCard label="Half day / leave" value={(data.counts.halfDay ?? 0) + (data.counts.leave ?? 0)} />
          <StatCard label="Weekly off / holiday" value={data.items.filter((i) => (i.ledger ? i.ledger.status === 'WEEKLY_OFF' || i.ledger.status === 'HOLIDAY' : i.day.status === 'OFF')).length} />
          <StatCard label="Missing out" value={data.counts.missingOut} />
          <StatCard label="Overtime" value={hm(data.counts.overtimeMinutes ?? 0)} />
        </div>
      )}

      {data?.offDay && (
        <p className="bg-neutral-soft text-neutral rounded-lg p-3 text-sm">
          Weekly off. Anyone who worked today still counts as present.
        </p>
      )}

      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isError && !data ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No one on attendance yet"
            description="Add employees and set how their attendance is tracked."
          />
        ) : data ? (
          <Table className={cn(q.isPlaceholderData && 'opacity-60 transition-opacity')}>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="hidden sm:table-cell">Type</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead className="hidden sm:table-cell">Work time</TableHead>
                <TableHead className="text-right">Overtime</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((it) => {
                const d = it.day;
                const led = it.ledger ?? null;
                return (
                  <TableRow key={it.userId}>
                    <TableCell>
                      <Link
                        href={attendanceHref({ userId: it.userId, month: data.date.slice(0, 7) })}
                        className="focus-visible:ring-ring rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2"
                      >
                        {it.name}
                      </Link>
                      <span className="text-muted-foreground block text-xs">
                        {it.designation ?? '—'}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden sm:table-cell">
                      {ATTENDANCE_LABEL[it.attendanceType]}
                    </TableCell>
                    <TableCell className="tabular">{led?.edited ? (led.inTime ?? '—') : d.inAt ? formatTime(d.inAt) : '—'}</TableCell>
                    <TableCell className="tabular">{led?.edited ? (led.outTime ?? '—') : d.outAt ? formatTime(d.outAt) : '—'}</TableCell>
                    <TableCell className="tabular hidden sm:table-cell">
                      {led?.edited
                        ? led.workedMinutes
                          ? hm(led.workedMinutes)
                          : '—'
                        : d.inAt && d.outAt
                          ? hm(Math.max(0, Math.round((Date.parse(d.outAt) - Date.parse(d.inAt)) / 60000)))
                          : '—'}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {led && led.overtimeMinutes > 0 ? (
                        <span className="font-medium">{hm(led.overtimeMinutes)}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                      {led?.overtimeSet ? (
                        <span className="text-muted-foreground block text-xs">set by HR</span>
                      ) : led && led.rawOvertime > 0 && led.overtimeMinutes !== led.rawOvertime ? (
                        <span className="text-muted-foreground block text-xs" title="Extra time under the company's grace or block is not counted">
                          {hm(led.rawOvertime)} worked over{led.overtimeMinutes === 0 ? ' (grace)' : ''}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5">
                        {led && (led.edited || led.status === 'HALF_DAY' || led.status === 'LEAVE') ? (
                          <span className="bg-neutral-soft text-neutral rounded-md px-2 py-0.5 text-xs font-medium">
                            {led.status === 'LEAVE' && led.leaveType ? led.leaveType : (LEDGER_LABEL[led.status] ?? led.status)}
                          </span>
                        ) : (
                          <StatusBadge kind="day" value={led ? (led.status === 'PRESENT' ? 'PRESENT' : led.status === 'ABSENT' ? 'ABSENT' : led.status === 'FUTURE' ? 'FUTURE' : 'OFF') : d.status} />
                        )}
                        {led?.edited && <Pencil className="text-muted-foreground size-3.5" aria-label="Edited by HR" />}
                        {d.missingOut && (
                          <TriangleAlert
                            className="text-warning size-3.5"
                            aria-label="No out time"
                          />
                        )}
                        {d.corrected && (
                          <Pencil
                            className="text-muted-foreground size-3.5"
                            aria-label="Corrected"
                          />
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`Actions for ${it.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link
                              href={attendanceHref({
                                userId: it.userId,
                                month: data.date.slice(0, 7),
                              })}
                            >
                              View month
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => setAction({ kind: 'edit', userId: it.userId, name: it.name, day: d, ledger: led })}
                          >
                            Edit day (status, time, overtime)…
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setAction({
                                kind: 'correct',
                                userId: it.userId,
                                name: it.name,
                                day: d,
                              })
                            }
                          >
                            {d.inAt ? 'Correct punch…' : 'Enter punch…'}
                          </DropdownMenuItem>
                          {d.inAt && (
                            <DropdownMenuItem
                              onSelect={() =>
                                setAction({
                                  kind: 'remove',
                                  userId: it.userId,
                                  name: it.name,
                                  day: d,
                                })
                              }
                            >
                              Remove day…
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : null}
      </div>

      {action?.kind === 'edit' && (
        <EditDayDialog userId={action.userId} name={action.name} date={date} ledger={action.ledger ?? null} onClose={() => setAction(null)} />
      )}
      {action?.kind === 'correct' && (
        <CorrectDayDialog
          userId={action.userId}
          name={action.name}
          date={date}
          day={action.day}
          onClose={() => setAction(null)}
        />
      )}
      {action?.kind === 'remove' && (
        <RemoveDayDialog
          userId={action.userId}
          name={action.name}
          date={date}
          onClose={() => setAction(null)}
        />
      )}
      <Panel>
        <ListRow title="Attendance corrections" sub="Handle missing punches and manual site attendance." href="/hr/attendance?tab=corrections" />
        <ListRow title="Device logs" sub="Check last sync, imported punches and unmapped employees." href="/hr/attendance/device-logs" />
      </Panel>
    </PageBody>
  );
}
