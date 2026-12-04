'use client';

import { saveWorkLocationBodySchema, WORK_LOCATION_TYPES, type WorkLocationDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { StatePicker } from '@/components/common/state-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Panel, Pill } from '../ui/primitives';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useDevices, useLocations, useSaveLocation } from '@/lib/api/hr-biometric';
import { cn } from '@/lib/utils';

export const LOCATION_TYPE_LABEL: Record<(typeof WORK_LOCATION_TYPES)[number], string> = {
  OFFICE: 'Office',
  FACTORY: 'Factory',
  SITE: 'Client site',
};

/** HR Masters → Organisation → Work locations: where people work, and which machines are there. */
export function LocationsPanel({ canEdit }: { canEdit: boolean }) {
  const q = useLocations();
  const devices = useDevices();
  const [editing, setEditing] = useState<WorkLocationDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Work locations</h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            The office, the factory and client sites. Each biometric machine is placed at one, and each
            employee works at one.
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
                <TableHead>Kind</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead>Biometric machines</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((l) => {
                const here = (devices.data ?? []).filter((d) => d.locationId === l.id);
                return (
                  <TableRow key={l.id}>
                    <TableCell className={cn('font-medium', !l.active && 'text-muted-foreground line-through')}>
                      {l.name}
                      {!l.active && <Badge variant="outline" className="ml-2">Off</Badge>}
                      {l.address && <span className="text-muted-foreground block text-xs font-normal">{l.address}</span>}
                    </TableCell>
                    <TableCell><Pill>{LOCATION_TYPE_LABEL[l.type]}</Pill></TableCell>
                    <TableCell>{l.state ?? '—'}</TableCell>
                    <TableCell className="tabular text-right">{l.employeeCount}</TableCell>
                    <TableCell>
                      {here.length === 0 ? (
                        <span className="text-muted-foreground">None</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {here.map((d) => (
                            <li key={d.id} className="flex items-center gap-2">
                              <span
                                aria-hidden
                                className={cn('size-1.5 rounded-full', d.status === 'ONLINE' ? 'bg-success' : d.status === 'STALE' ? 'bg-warning' : 'bg-muted-foreground')}
                              />
                              {d.name ?? d.serial}
                              <span className="text-muted-foreground text-xs">
                                {d.status === 'ONLINE' ? 'online' : d.status === 'STALE' ? 'no punches for over a day' : 'never reported'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                    <TableCell>
                      {canEdit && (
                        <Button variant="ghost" size="sm" onClick={() => setEditing(l)}>
                          Edit
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      )}
      {editing && (
        <LocationDialog key={editing === 'new' ? 'new' : editing.id} location={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function LocationDialog({ location, onClose }: { location: WorkLocationDto | null; onClose: () => void }) {
  const save = useSaveLocation(location?.id ?? null);
  const [name, setName] = useState(location?.name ?? '');
  const [type, setType] = useState<WorkLocationDto['type']>(location?.type ?? 'OFFICE');
  const [state, setState] = useState<string | null>(location?.state ?? null);
  const [address, setAddress] = useState(location?.address ?? '');
  const [active, setActive] = useState(location?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = saveWorkLocationBodySchema.safeParse({ name, type, state, address: address.trim() || null, active });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the values.');
    setError(null);
    save.mutate(parsed.data, {
      onSuccess: () => {
        toast.success('Saved');
        onClose();
      },
      onError: (err) => setError(err instanceof ApiError ? err.message : 'Something went wrong.'),
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{location ? `Edit ${location.name}` : 'Add a location'}</DialogTitle>
            <DialogDescription>The state decides which professional tax and welfare fund rules apply.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="loc-name" className="text-xs font-medium">Name</Label>
            <Input id="loc-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Kind</Label>
              <Select value={type} onValueChange={(v) => setType(v as WorkLocationDto['type'])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {WORK_LOCATION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>{LOCATION_TYPE_LABEL[t]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">State</Label>
              <StatePicker value={state ?? ''} onChange={(c) => setState(c || null)} clearable />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="loc-address" className="text-xs font-medium">Address (optional)</Label>
            <Input id="loc-address" maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          {location && (
            <div className="flex items-center gap-2">
              <Switch id="loc-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="loc-active" className="text-sm">In use</Label>
            </div>
          )}
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
