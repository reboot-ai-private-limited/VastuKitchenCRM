'use client';

import type { BiometricDeviceDto } from '@vastu/contracts';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useBiometricStatus, useDevices, useLocations, usePlaceDevice, useSyncDevices } from '@/lib/api/hr-biometric';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const NONE = '__none__';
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
            Machines are read from SalaryBox. Place each one at a location so new joiners can be put on the
            right machine. Machines are added or removed in the SalaryBox app, not here.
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
        <ul className="bg-card divide-y rounded-xl border">
          {q.data.map((d) => (
            <DeviceRow key={d.id} device={d} canEdit={canEdit} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DeviceRow({ device: d, canEdit }: { device: BiometricDeviceDto; canEdit: boolean }) {
  const locations = useLocations();
  const place = usePlaceDevice(d.id);
  const s = STATUS[d.status];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{d.name ?? d.serial}</p>
        <p className="text-muted-foreground text-xs">
          {[d.model, `Serial ${d.serial}`, d.enrolledCount !== null ? `${d.enrolledCount} people on it` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs">
          <span aria-hidden className={cn('size-1.5 rounded-full', s.dot)} />
          {s.text}
          {d.lastActive && <span className="text-muted-foreground">· last punch {formatDate(d.lastActive)}</span>}
        </p>
      </div>
      {canEdit ? (
        <Select
          value={d.locationId ?? NONE}
          onValueChange={(v) =>
            place.mutate(
              { locationId: v === NONE ? null : v },
              { onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save.') },
            )
          }
          disabled={place.isPending}
        >
          <SelectTrigger className="w-48" aria-label={`Location of ${d.name ?? d.serial}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Not placed</SelectItem>
            {(locations.data ?? []).filter((l) => l.active).map((l) => (
              <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Badge variant="secondary">{d.locationName ?? 'Not placed'}</Badge>
      )}
    </li>
  );
}
