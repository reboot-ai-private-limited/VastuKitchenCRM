'use client';

import type { DevicePersonDto } from '@vastu/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { PageBody, PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useMyPermissions } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';
import { linkedMessage, useDevicePeople, useLinkBiometric } from '@/lib/api/hr-biometric';
import { useAuth } from '@/lib/auth';
import { businessDate, formatTime } from '@/lib/format';
import { Panel, Pill } from '../ui/primitives';
import { PickEmployee } from './link-dialogs';

const SOURCE = { THIS_MACHINE: '', OTHER_MACHINE: ' (other machine)', APP: ' (app)' } as const;

/** One machine: everyone on it and their punches on a day, whether or not they are linked. */
export function DevicePeople({ deviceId }: { deviceId: string }) {
  const { user } = useAuth();
  const perms = useMyPermissions();
  const canEdit = user?.role === 'ADMIN' || perms.data?.employees.level === 'EDIT';
  const today = businessDate();
  const [date, setDate] = useState(today);
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const [picking, setPicking] = useState<DevicePersonDto | null>(null);
  const q = useDevicePeople(deviceId, date);
  const link = useLinkBiometric();

  const everyone = q.data ? [...q.data.people, ...q.data.appOnly] : [];
  const taken = new Set(everyone.flatMap((p) => (p.userId ? [p.userId] : [])));
  const unlinked = everyone.filter((p) => !p.userId).length;
  const filtered = (list: DevicePersonDto[]) => (onlyUnlinked ? list.filter((p) => !p.userId) : list);

  function table(list: DevicePersonDto[]) {
    return (
      <Panel>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name at SalaryBox</TableHead>
              <TableHead>Machine ID</TableHead>
              <TableHead>Punches</TableHead>
              <TableHead>Employee here</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((p) => (
              <TableRow key={p.providerStaffId}>
                <TableCell className="font-medium">
                  {p.name}
                  {p.phoneLast4 && <span className="text-muted-foreground block text-xs font-normal">…{p.phoneLast4}</span>}
                </TableCell>
                <TableCell className="tabular">{p.biometricId ?? '—'}</TableCell>
                <TableCell className="tabular text-sm">
                  {p.punches.length === 0 ? (
                    <span className="text-muted-foreground">None</span>
                  ) : (
                    p.punches.map((x) => `${x.kind === 'OTHER' ? '' : `${x.kind} `}${formatTime(x.at)}${SOURCE[x.source]}`).join(', ')
                  )}
                </TableCell>
                <TableCell>
                  {p.userId ? (
                    <Link className="underline-offset-4 hover:underline" href={`/hr/employees/${p.userId}`}>
                      {p.userName ?? 'Linked'}
                    </Link>
                  ) : canEdit ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" disabled={link.isPending} onClick={() => setPicking(p)}>
                        Link to employee
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link
                          href={`/hr/employees/onboard?step=person&name=${encodeURIComponent(p.name)}&link=${p.providerStaffId}${p.biometricId ? `&device=${deviceId}` : ''}`}
                        >
                          Create employee
                        </Link>
                      </Button>
                    </div>
                  ) : (
                    <Pill>Not linked</Pill>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    );
  }

  return (
    <PageBody>
      <p className="text-muted-foreground text-xs">
        <Link href="/hr/attendance/device-logs" className="text-primary">Device logs</Link> › Machine
      </p>
      <PageHeader
        title={q.data ? (q.data.device.name ?? q.data.device.serial) : 'Machine'}
        description={
          q.data
            ? `${q.data.device.serial} · ${q.data.device.locationName ?? 'Not placed'}. Punches of people who are not linked are shown here only; they do not count in attendance or payroll.`
            : undefined
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="dp-date" className="text-xs font-medium">Day</Label>
          <Input id="dp-date" type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <Button variant={onlyUnlinked ? 'default' : 'outline'} aria-pressed={onlyUnlinked} onClick={() => setOnlyUnlinked((v) => !v)}>
          Not linked ({unlinked})
        </Button>
      </div>
      {q.isPending ? (
        <Skeleton className="h-64 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <h2 className="text-sm font-semibold">On this machine ({q.data.people.length})</h2>
          {table(filtered(q.data.people))}
          {q.data.appOnly.length > 0 && (
            <>
              <h2 className="text-sm font-semibold">Not on this machine, punched from the app ({q.data.appOnly.length})</h2>
              {table(filtered(q.data.appOnly))}
            </>
          )}
        </>
      )}
      {picking && (
        <PickEmployee
          person={picking}
          taken={taken}
          onClose={() => setPicking(null)}
          onPick={(userId) => {
            const { providerStaffId, biometricId } = picking;
            setPicking(null);
            link.mutate(
              { userId, providerStaffId, deviceId: biometricId ? deviceId : null },
              {
                onSuccess: (r) => toast.success(linkedMessage(r)),
                onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not link.'),
              },
            );
          }}
        />
      )}
    </PageBody>
  );
}
