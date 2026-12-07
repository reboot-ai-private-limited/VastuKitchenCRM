'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { StatCard } from '@/components/common/stat-card';
import { AttendanceTabs } from '@/components/hr/attendance/attendance-tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useBiometricStatus, useDevices, useLastPunchSync, usePunchPushes, useRetryPush, useSyncPunches } from '@/lib/api/hr-biometric';
import { addDays, businessDate, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Attendance → Device logs: the machines, the last import, and punches nobody here owns yet. */
export function DeviceLogs() {
  const status = useBiometricStatus();
  const devices = useDevices();
  const last = useLastPunchSync();
  const sync = useSyncPunches();
  const today = businessDate();
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const connected = status.data?.configured ?? false;

  function run() {
    sync.mutate(
      { from, to },
      {
        onSuccess: (r) =>
          toast.success(`${r.imported} person-days imported${r.unmapped.length ? `, ${r.unmapped.length} unlinked` : ''}`),
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not import punches.'),
      },
    );
  }

  return (
    <PageBody>
      <AttendanceTabs />
      <PageHeader
        title="Device logs"
        description="Punches come from the biometric machines through SalaryBox. Days HR has corrected, and locked payroll months, are never changed."
      />

      {status.data && !connected && (
        <p className="bg-warning-soft text-warning rounded-md p-3 text-sm" role="status">
          SalaryBox is not connected yet, so there is nothing to import. Set <code>SALARYBOX_API_KEY</code> on the server.
        </p>
      )}

      <section className="bg-card space-y-3 rounded-xl border p-4">
        <h2 className="text-sm font-semibold">Import punches</h2>
        <p className="text-muted-foreground text-xs">It also runs by itself every few minutes. Use this to catch up on older days.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="dl-from" className="text-xs font-medium">From</Label>
            <Input id="dl-from" type="date" max={to} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dl-to" className="text-xs font-medium">To</Label>
            <Input id="dl-to" type="date" min={from} max={today} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button onClick={run} disabled={!connected || sync.isPending || !from || !to}>
            <RefreshCw className={cn(sync.isPending && 'animate-spin')} /> {sync.isPending ? 'Importing…' : 'Import now'}
          </Button>
        </div>
      </section>

      {last.isPending ? (
        <Skeleton className="h-24 w-full rounded-xl" aria-hidden />
      ) : last.isError ? (
        <ErrorState error={last.error} onRetry={() => last.refetch()} />
      ) : last.data ? (
        <>
          <p className="text-muted-foreground text-xs">
            Last import {formatDate(last.data.at)} · {last.data.from} to {last.data.to}
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Person-days imported" value={last.data.imported} />
            <StatCard label="Left as corrected" value={last.data.skippedCorrected} sub="HR set these days" />
            <StatCard label="Payroll locked" value={last.data.skippedLocked} sub="month already closed" />
            <StatCard label="Unlinked people" value={last.data.unmapped.length} sub="punched, not linked here" />
          </div>
          {last.data.unmapped.length > 0 && (
            <section className="bg-card overflow-hidden rounded-xl border">
              <h2 className="border-b px-4 py-3 text-sm font-semibold">Punches from people not linked to an employee</h2>
              <ul className="divide-y text-sm">
                {last.data.unmapped.map((u) => (
                  <li key={u.providerStaffId} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="flex-1">{u.name ?? u.providerStaffId}</span>
                    <span className="text-muted-foreground tabular text-xs">{u.punches} punches</span>
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground border-t px-4 py-2 text-xs">
                Open a machine below to link each person to an employee, or to create one.
              </p>
            </section>
          )}
        </>
      ) : (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">No import yet.</p>
      )}

      <SentCorrections />

      <section className="bg-card overflow-hidden rounded-xl border">
        <h2 className="border-b px-4 py-3 text-sm font-semibold">Machines</h2>
        {(devices.data ?? []).length === 0 ? (
          <p className="text-muted-foreground p-4 text-sm">
            No machines yet. Add them in <Link className="underline" href="/hr/masters?section=devices">HR Masters</Link>.
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {devices.data!.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5">
                <span
                  aria-hidden
                  className={cn('size-2 rounded-full', d.status === 'ONLINE' ? 'bg-success' : d.status === 'STALE' ? 'bg-warning' : 'bg-muted-foreground')}
                />
                <Link className="flex-1 underline-offset-4 hover:underline" href={`/hr/attendance/devices/${d.id}`}>
                  {d.name ?? d.serial}
                </Link>
                <span className="text-muted-foreground text-xs">{d.locationName ?? 'Not placed'}</span>
                <span className="text-muted-foreground text-xs">{d.lastActive ? `last punch ${formatDate(d.lastActive)}` : 'never reported'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageBody>
  );
}

const PUSH = { SENT: 'Sent', FAILED: 'Failed', NOT_SENT: 'Not sent' } as const;

/** What happened when HR's corrections were sent back to SalaryBox. */
function SentCorrections() {
  const q = usePunchPushes();
  const retry = useRetryPush();
  if (!q.data?.length) return null;
  return (
    <section className="bg-card overflow-hidden rounded-xl border">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Corrections sent to SalaryBox</h2>
      <ul className="divide-y text-sm">
        {q.data.map((p) => (
          <li key={`${p.userId}|${p.date}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <span className="min-w-0 flex-1">
              {p.userName ?? 'Former employee'} · {formatDate(p.date)}
              {p.reason && <span className="text-muted-foreground block text-xs">{p.reason}</span>}
            </span>
            <span className={cn('text-xs font-medium', p.status === 'SENT' ? 'text-success' : p.status === 'FAILED' ? 'text-destructive' : 'text-warning')}>
              {PUSH[p.status]}
            </span>
            {p.status !== 'SENT' && (
              <Button
                size="sm"
                variant="ghost"
                disabled={retry.isPending}
                onClick={() =>
                  retry.mutate(p, { onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not send.') })
                }
              >
                Retry
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
