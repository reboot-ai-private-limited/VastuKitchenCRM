'use client';

import { Fingerprint } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton } from '@/components/common/confirm-button';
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
  linkedMessage,
  useEnrol,
  useLinkBiometric,
  useUnlinkBiometric,
  useLocations,
  useSetEmployeeBiometric,
} from '@/lib/api/hr-biometric';
import { PickProviderPerson } from './link-dialogs';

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
  const [picking, setPicking] = useState(false);
  const link = useLinkBiometric();
  const unlink = useUnlinkBiometric();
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
      {b?.linked ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm">
            <span className="text-success font-medium">Linked</span>
            {b.biometricId && (
              <> · ID on the machine: <span className="font-mono font-semibold">{b.biometricId}</span></>
            )}
            {b.deviceName && <span className="text-muted-foreground"> · {b.deviceName}</span>}
            {b.biometricId && b.enrolledAt === null && <span className="text-warning"> · add them on the machine by hand</span>}
          </p>
          <ConfirmButton
            title="Remove this link?"
            description="Their new punches stop coming into attendance. Nothing changes on the machine or in SalaryBox."
            confirmLabel="Unlink"
            onConfirm={() => unlink.mutate(userId, { onError: fail })}
          >
            <Button type="button" variant="ghost" size="sm">Unlink</Button>
          </ConfirmButton>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">
            Not linked yet. You can do this later; it does not stop them going live.
          </p>
          {status.data?.configured && (
            <Button type="button" onClick={() => setPicking(true)} disabled={link.isPending}>
              {link.isPending ? 'Linking…' : 'Already on a machine: choose them'}
            </Button>
          )}
        </div>
      )}
      {picking && (
        <PickProviderPerson
          userId={userId}
          onClose={() => setPicking(false)}
          onPick={(providerStaffId) => {
            setPicking(false);
            link.mutate(
              { userId, providerStaffId },
              { onSuccess: (r) => toast.success(linkedMessage(r)), onError: fail },
            );
          }}
        />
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
          <ConfirmButton
            title="Send to this machine?"
            description="Use this for someone new to the machine. If SalaryBox has nobody with their name and number, a new person is added there. If they are already on a machine, choose them instead."
            confirmLabel="Send"
            onConfirm={() =>
              enrol.mutate(chosen, {
                onSuccess: (r) => (r.result === 'added' ? toast.success(r.message) : toast.message(r.message)),
                onError: fail,
              })
            }
          >
            <Button type="button" variant="outline" disabled={!chosen || enrol.isPending}>
              {enrol.isPending ? 'Sending…' : 'New to the machine: send'}
            </Button>
          </ConfirmButton>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          SalaryBox is not connected, so people cannot be sent to a machine from here. If you added them
          on the machine by hand, type their ID below.
        </p>
      )}

      {!status.data?.configured && (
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
      )}
    </div>
  );
}
