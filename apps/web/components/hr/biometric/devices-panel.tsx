'use client';

import type { BiometricDeviceDto } from '@vastu/contracts';
import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel, Pill } from '../ui/primitives';
import { ApiError } from '@/lib/api/client';
import { useBiometricStatus, useDevices, useSyncDevices } from '@/lib/api/hr-biometric';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATUS: Record<BiometricDeviceDto['status'], { text: string; dot: string }> = {
  ONLINE: { text: 'Online', dot: 'bg-success' },
  STALE: { text: 'No punches for over a day', dot: 'bg-warning' },
  UNKNOWN: { text: 'Never reported', dot: 'bg-muted-foreground' },
};

/** HR Masters → Time & attendance → Biometric machines: what is installed where. */
export function DevicesPanel({ canEdit }: { canEdit: boolean }) {
  const status = useBiometricStatus();
  const q = useDevices();
  const sync = useSyncDevices();
  const connected = status.data?.configured ?? false;

  function refresh() {
    sync.mutate(undefined, {
      onSuccess: (r) =>
        toast.success(r.added > 0 ? `${r.found} machines found, ${r.added} new` : `${r.found} machines up to date`),
      onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not read the machines.'),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Biometric machines</h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            Machines are read from SalaryBox, and added or removed in the SalaryBox app. To place one,
            edit its location in{' '}
            <Link className="underline" href="/hr/masters?section=locations">Work locations</Link>.
          </p>
        </div>
        {canEdit && (
          <Button onClick={refresh} disabled={sync.isPending || !connected}>
            <RefreshCw className={cn(sync.isPending && 'animate-spin')} /> Refresh from SalaryBox
          </Button>
        )}
      </div>
      {status.data && !connected && (
        <p className="bg-warning-soft text-warning rounded-md p-3 text-sm" role="status">
          SalaryBox is not connected yet. Set <code>SALARYBOX_API_KEY</code> on the server, restart it, then
          refresh here.
        </p>
      )}
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">
          No machines yet.{connected ? ' Press Refresh to read them from SalaryBox.' : ''}
        </p>
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Machine</TableHead>
                <TableHead>Serial</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead>Last punch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Location</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((d) => (
                <DeviceRow key={d.id} device={d} />
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}

function DeviceRow({ device: d }: { device: BiometricDeviceDto }) {
  const s = STATUS[d.status];
  return (
    <TableRow>
      <TableCell className="font-medium">
        <Link className="underline-offset-4 hover:underline" href={`/hr/attendance/devices/${d.id}`}>
          {d.name ?? d.serial}
        </Link>
        {d.model && <span className="text-muted-foreground block text-xs font-normal">{d.model}</span>}
      </TableCell>
      <TableCell className="text-muted-foreground">{d.serial}</TableCell>
      <TableCell className="tabular text-right">{d.enrolledCount ?? '—'}</TableCell>
      <TableCell className="text-muted-foreground">{d.lastActive ? formatDate(d.lastActive) : '—'}</TableCell>
      <TableCell>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className={cn('size-1.5 rounded-full', s.dot)} />
          {s.text}
        </span>
      </TableCell>
      <TableCell>
        <Pill>{d.locationName ?? 'Not placed'}</Pill>
      </TableCell>
    </TableRow>
  );
}
