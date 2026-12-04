'use client';

import { Fingerprint } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import {
  useBiometricStatus,
  useDevices,
  useEmployeeBiometric,
  useEnrol,
  useLocations,
  useSetEmployeeBiometric,
} from '@/lib/api/hr-biometric';

/**
 * Where a person works and their ID on the biometric machine. Optional: it can be done during
 * onboarding or later from their profile.
 */
export function BiometricCard({ userId }: { userId: string }) {
  const bio = useEmployeeBiometric(userId);
  const locations = useLocations();
  const setBio = useSetEmployeeBiometric(userId);

  if (bio.isPending) return null;
  const b = bio.data;
  const locationId = b?.locationId ?? '';
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong.');

  return (
    <section className="bg-card space-y-3 rounded-xl border p-4">
      <div className="flex items-center gap-2">
        <Fingerprint className="text-muted-foreground size-4" aria-hidden />
        <h2 className="text-sm font-semibold">Work location and biometric ID</h2>
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-medium">Works at</Label>
        <Select
          value={locationId || '__none__'}
          onValueChange={(v) => setBio.mutate({ locationId: v === '__none__' ? null : v }, { onError: fail })}
        >
          <SelectTrigger className="w-full sm:w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">Not set</SelectItem>
            {(locations.data ?? []).filter((l) => l.active).map((l) => (
              <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <BiometricMachine userId={userId} />
    </section>
  );
}

/**
 * The person's ID on the biometric machine and the way to get them onto one. Machines at their
 * work location come first; "A machine at another place" shows all of them.
 */
export function BiometricMachine({ userId }: { userId: string }) {
  const bio = useEmployeeBiometric(userId);
  const status = useBiometricStatus();
  const devices = useDevices();
  const setBio = useSetEmployeeBiometric(userId);
  const enrol = useEnrol(userId);
  const [deviceId, setDeviceId] = useState<string>('');
  const [manual, setManual] = useState('');
  const [anywhere, setAnywhere] = useState(false);
  if (bio.isPending) return null;
  const b = bio.data;
  const locationId = b?.locationId ?? '';
  const here = (devices.data ?? []).filter((d) => !locationId || d.locationId === locationId || !d.locationId);
  const machines = anywhere ? (devices.data ?? []) : here;
  // One machine at their place: it is the obvious choice.
  const chosen = deviceId || (!anywhere && here.length === 1 ? here[0]!.id : '');
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong.');

  return (
    <div className="space-y-3">
      {b?.biometricId ? (
        <p className="text-sm">
          ID on the machine: <span className="font-mono font-semibold">{b.biometricId}</span>
          {b.deviceName && <span className="text-muted-foreground"> · {b.deviceName}</span>}
          {b.enrolledAt === null && <span className="text-warning"> · add them on the machine by hand</span>}
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">Not on a machine yet.</p>
      )}

      {status.data?.configured ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs font-medium">Machine</Label>
            <Select value={chosen} onValueChange={setDeviceId}>
              <SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Choose a machine" /></SelectTrigger>
              <SelectContent>
                {machines.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name ?? d.serial}{d.locationName ? ` · ${d.locationName}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-xs">
            <Switch checked={anywhere} onCheckedChange={setAnywhere} aria-label="A machine at another place" />A machine at another place
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={!chosen || enrol.isPending}
            onClick={() =>
              enrol.mutate(chosen, {
                onSuccess: (r) => (r.result === 'added' ? toast.success(r.message) : toast.message(r.message)),
                onError: fail,
              })
            }
          >
            {enrol.isPending ? 'Sending…' : 'Send to machine'}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          SalaryBox is not connected, so people cannot be sent to a machine from here. If you added them
          on the machine by hand, type their ID below.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`bio-${userId}`} className="text-xs font-medium">Type the ID by hand</Label>
          <Input id={`bio-${userId}`} className="w-40" maxLength={40} value={manual} onChange={(e) => setManual(e.target.value)} />
        </div>
        <Button
          type="button"
          variant="ghost"
          disabled={!manual.trim() || setBio.isPending}
          onClick={() =>
            setBio.mutate({ biometricId: manual.trim() }, { onSuccess: () => { setManual(''); toast.success('Saved'); }, onError: fail })
          }
        >
          Save ID
        </Button>
      </div>
    </div>
  );
}
