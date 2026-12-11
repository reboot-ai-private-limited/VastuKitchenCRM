'use client';

import { saveWorkLocationBodySchema, type WorkLocationDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ErrorState } from '@/components/common/error-state';
import { StatePicker } from '@/components/common/state-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Panel } from '../ui/primitives';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import {
  useBiometricStatus,
  useDeleteLocation,
  useDevices,
  useLocations,
  usePlaceDevice,
  useSaveLocation,
  useSyncDevices,
} from '@/lib/api/hr-biometric';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

/** HR Masters → Organisation → Work locations: where people work, and which machines are there. */
export function LocationsPanel({ canEdit }: { canEdit: boolean }) {
  const q = useLocations();
  const [editing, setEditing] = useState<WorkLocationDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Work locations</h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            The office, the factory and client sites. Each biometric machine is placed at one, and
            each employee works at one.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add a location
          </Button>
        )}
      </div>
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">
          No locations yet. Add the office and the factory to start.
        </p>
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Location</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((l) => (
                <TableRow key={l.id}>
                  <TableCell
                    className={cn('font-medium', !l.active && 'text-muted-foreground line-through')}
                  >
                    {l.name}
                    {!l.active && (
                      <Badge variant="outline" className="ml-2">
                        Off
                      </Badge>
                    )}
                    {l.address && (
                      <span className="text-muted-foreground block text-xs font-normal">
                        {l.address}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>{l.state ?? '—'}</TableCell>
                  <TableCell className="tabular text-right">{l.employeeCount}</TableCell>
                  <TableCell>
                    {canEdit && (
                      <Button variant="ghost" size="sm" onClick={() => setEditing(l)}>
                        Edit
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      )}
      {editing && (
        <LocationDialog
          key={editing === 'new' ? 'new' : editing.id}
          location={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function LocationDialog({
  location,
  onClose,
}: {
  location: WorkLocationDto | null;
  onClose: () => void;
}) {
  // The id is kept after the first save, so a retry (placing a machine failed) updates, not adds.
  const [savedId, setSavedId] = useState(location?.id ?? null);
  const save = useSaveLocation(savedId);
  const place = usePlaceDevice();
  const devices = useDevices();
  const status = useBiometricStatus();
  const sync = useSyncDevices();
  /** Ticks the person changed; the rest follow what is saved. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const isHere = (d: { locationId: string | null }) => !!savedId && d.locationId === savedId;
  const remove = useDeleteLocation();
  const { user: me } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const canDelete = !!location && location.employeeCount === 0 && me?.role === 'ADMIN' && me.isLead;
  const busy = save.isPending || place.isPending || remove.isPending;
  const [name, setName] = useState(location?.name ?? '');
  const [state, setState] = useState<string | null>(location?.state ?? null);
  const [address, setAddress] = useState(location?.address ?? '');
  const [active, setActive] = useState(location?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  const body = () =>
    saveWorkLocationBodySchema.safeParse({ name, state, address: address.trim() || null, active });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = body();
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the values.');
    setError(null);
    let id: string;
    try {
      id = (await save.mutateAsync(parsed.data)).id;
      setSavedId(id);
    } catch (err) {
      return setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    }
    try {
      for (const d of devices.data ?? []) {
        const here = d.locationId === id;
        const wanted = ticks[d.id] ?? here;
        if (wanted !== here) await place.mutateAsync({ id: d.id, locationId: wanted ? id : null });
      }
    } catch (err) {
      const why = err instanceof ApiError ? err.message : 'Something went wrong.';
      return setError(`The location is saved, but a machine could not be placed. ${why}`);
    }
    toast.success('Saved');
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{location ? `Edit ${location.name}` : 'Add a location'}</DialogTitle>
            <DialogDescription>
              The state decides which professional tax and welfare fund rules apply.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="loc-name" className="text-xs font-medium">
              Name
            </Label>
            <Input
              id="loc-name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <div className="space-y-1">
              <Label className="text-xs font-medium">State</Label>
              <StatePicker value={state ?? ''} onChange={(c) => setState(c || null)} clearable />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="loc-address" className="text-xs font-medium">
              Address (optional)
            </Label>
            <Input
              id="loc-address"
              maxLength={300}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          {location && (
            <div className="flex items-center gap-2">
              <Switch id="loc-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="loc-active" className="text-sm">
                In use
              </Label>
            </div>
          )}
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium">Biometric machines (optional)</legend>
            {(devices.data ?? []).length === 0 ? (
              <div className="bg-muted space-y-2 rounded-md p-3 text-sm">
                <p>No machines have been read from SalaryBox yet.</p>
                {status.data?.configured ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={sync.isPending}
                    onClick={() =>
                      sync.mutate(undefined, {
                        onError: (err) =>
                          setError(
                            err instanceof ApiError ? err.message : 'Could not read the machines.',
                          ),
                      })
                    }
                  >
                    {sync.isPending ? 'Reading…' : 'Refresh from SalaryBox'}
                  </Button>
                ) : (
                  <p className="text-muted-foreground">SalaryBox is not connected on the server.</p>
                )}
              </div>
            ) : (
              <ul className="divide-y rounded-md border text-sm">
                {devices.data!.map((d) => {
                  const ticked = ticks[d.id] ?? isHere(d);
                  const elsewhere = d.locationId && !isHere(d) ? d.locationName : null;
                  return (
                    <li key={d.id} className="flex items-start gap-3 px-3 py-2.5">
                      <Checkbox
                        id={`loc-dev-${d.id}`}
                        checked={ticked}
                        onCheckedChange={(v) => setTicks((t) => ({ ...t, [d.id]: v === true }))}
                      />
                      <Label htmlFor={`loc-dev-${d.id}`} className="block font-normal">
                        <span className="font-medium">{d.name ?? d.serial}</span>
                        <span className="text-muted-foreground block text-xs">{d.serial}</span>
                        {elsewhere && (
                          <span
                            className={cn(
                              'block text-xs',
                              ticked ? 'text-warning' : 'text-muted-foreground',
                            )}
                          >
                            {ticked ? `Will move here from ${elsewhere}` : `Now at ${elsewhere}`}
                          </span>
                        )}
                      </Label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            {canDelete && (
              <Button
                type="button"
                variant="destructive"
                className="mr-auto"
                onClick={() => setConfirming(true)}
                disabled={busy}
              >
                Delete
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
          <AlertDialog open={confirming} onOpenChange={(o) => !o && !remove.isPending && setConfirming(false)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {location?.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the location for good. It cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(location!.id, {
                      onSuccess: () => {
                        toast.success('Deleted');
                        setConfirming(false);
                        onClose();
                      },
                      onError: (err) => {
                        setConfirming(false);
                        toast.error(err instanceof ApiError ? err.message : 'Could not delete.');
                      },
                    })
                  }
                >
                  {remove.isPending ? 'Deleting…' : 'Delete'}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </form>
      </DialogContent>
    </Dialog>
  );
}
