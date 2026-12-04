'use client';

import type { DesignationDto, StaffRole } from '@vastu/contracts';
import { Plus, Tags } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Pill } from '../ui/primitives';
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import {
  useApplyDesignationRole,
  useCreateDesignation,
  useDesignationList,
  useUpdateDesignation,
} from '@/lib/api/hr';
import { useAuth } from '@/lib/auth';
import { useHrPolicies } from '@/lib/api/hr-settings';
import { designationRuleChips } from '@/lib/hr-settings';
import { ROLE_LABEL, assignableRoles } from '@/lib/hr';
import { ConfirmButton } from '@/components/common/confirm-button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';

/**
 * The designation master, inside HR settings: the job titles people can be given, the app access
 * each carries, and which rules differ for it. Names are unique; a rename updates everyone who holds it.
 */
export function DesignationsPanel({ canEdit }: { canEdit: boolean }) {
  const policies = useHrPolicies();
  const q = useDesignationList(true);
  const create = useCreateDesignation();
  const update = useUpdateDesignation();
  const { user: me } = useAuth();
  const roles = assignableRoles(me?.role);
  const apply = useApplyDesignationRole();
  const [name, setName] = useState('');
  const [newRole, setNewRole] = useState<StaffRole | ''>('');
  const [addError, setAddError] = useState<string | null>(null);
  const [rename, setRename] = useState<DesignationDto | null>(null);
  const [deactivate, setDeactivate] = useState<DesignationDto | null>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (!newRole) return setAddError('Choose what they work as.');
    setAddError(null);
    create.mutate(
      { name: n, role: newRole },
      {
        onSuccess: () => {
          toast.success(`“${n}” added`);
          setName('');
          setNewRole('');
        },
        onError: (err) =>
          setAddError(
            err instanceof ApiError && err.status === 409
              ? 'That designation already exists.'
              : message(err),
          ),
      },
    );
  }

  const list = q.data ?? [];
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Designations</h2>
        <p className="text-muted-foreground max-w-prose text-sm">
          The job titles people can be given. Each says what its people work as (their app access),
          and leave, overtime and other rules can differ by designation.
        </p>
      </div>

      {canEdit && (
        <form
          onSubmit={add}
          className="bg-card shadow-card flex flex-wrap items-start gap-2 rounded-xl border p-4"
        >
          <div className="min-w-52 flex-1 space-y-1">
            <Label htmlFor="des-new" className="sr-only">
              New designation
            </Label>
            <Input
              id="des-new"
              placeholder="New designation, e.g. Site Supervisor"
              maxLength={60}
              value={name}
              aria-invalid={!!addError}
              onChange={(e) => setName(e.target.value)}
            />
            {addError && (
              <p role="alert" className="text-danger text-xs">
                {addError}
              </p>
            )}
          </div>
          <div className="w-52">
            <Label htmlFor="des-new-role" className="sr-only">
              Works as
            </Label>
            <Select value={newRole} onValueChange={(v) => setNewRole(v as StaffRole)}>
              <SelectTrigger id="des-new-role" className="w-full">
                <SelectValue placeholder="Works as" />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={name.trim() === '' || !newRole || create.isPending}>
            <Plus /> {create.isPending ? 'Adding…' : 'Add'}
          </Button>
        </form>
      )}

      <div className="bg-card shadow-card overflow-hidden rounded-xl border">
        {q.isPending ? (
          <div className="space-y-3 p-4" aria-hidden>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Tags}
            title="No designations yet"
            description="Add the first one above."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Designation</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead>Works as</TableHead>
                <TableHead>Own rules</TableHead>
                <TableHead>Active</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className={cn('font-medium', !d.active && 'text-muted-foreground line-through')}>
                    {d.name}
                  </TableCell>
                  <TableCell className="tabular text-right">{d.people}</TableCell>
                  <TableCell className="w-44">
                  <Select
                    value={d.role ?? ''}
                    disabled={!canEdit || update.isPending || roles.length === 0}
                    onValueChange={(v) =>
                      update.mutate(
                        { id: d.id, role: v as StaffRole },
                        {
                          onSuccess: () =>
                            toast.success(
                              d.people > 0
                                ? 'Saved. People already in it keep their access until you apply it.'
                                : 'Access saved',
                            ),
                          onError: (e) => toast.error(message(e)),
                        },
                      )
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      className={cn('w-full', !d.role && 'border-warning text-warning')}
                      aria-label={`Works as, for ${d.name}`}
                    >
                      <SelectValue placeholder="Choose access" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1">
                      {designationRuleChips(policies.data ?? [], d.name).map((c) => (
                        <Link key={c.section} href={`/hr/masters?section=${c.section}`}>
                          <Pill>Own {c.label}</Pill>
                        </Link>
                      ))}
                    </span>
                  </TableCell>
                  <TableCell>
                <Switch
                  aria-label={`${d.name} is active`}
                  checked={d.active}
                  disabled={!canEdit || update.isPending}
                  onCheckedChange={(on) => {
                    if (!on) return setDeactivate(d);
                    update.mutate(
                      { id: d.id, active: true },
                      {
                        onSuccess: () => toast.success(`“${d.name}” is active again`),
                        onError: (e) => toast.error(message(e)),
                      },
                    );
                  }}
                />
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1">
                {canEdit && d.role && d.people > 0 && (
                  <ConfirmButton
                    title={`Give the ${d.people} ${d.people === 1 ? 'person' : 'people'} in “${d.name}” ${ROLE_LABEL[d.role]} access?`}
                    description="Anyone with a different access is changed and signed out, so it takes effect when they sign in again. Admins are left as they are unless you are a Super admin."
                    confirmLabel="Apply"
                    onConfirm={() =>
                      apply.mutate(d.id, {
                        onSuccess: (r) =>
                          toast.success(
                            r.changed === 0
                              ? 'Everyone already had it'
                              : `${r.changed} changed${r.skipped ? `, ${r.skipped} skipped` : ''}`,
                          ),
                        onError: (e) => toast.error(message(e)),
                      })
                    }
                  >
                    <Button variant="ghost" size="sm" disabled={apply.isPending}>
                      Apply to all
                    </Button>
                  </ConfirmButton>
                )}
                      {canEdit && (
                        <Button variant="ghost" size="sm" onClick={() => setRename(d)}>
                          Rename
                        </Button>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {rename && <RenameDialog key={rename.id} d={rename} onClose={() => setRename(null)} />}
      {deactivate && (
        <Dialog open onOpenChange={(o) => !o && !update.isPending && setDeactivate(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Deactivate “{deactivate.name}”?</DialogTitle>
              <DialogDescription>
                It stops being offered when adding or editing employees. People who already have it
                keep it.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDeactivate(null)}
                disabled={update.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: deactivate.id, active: false },
                    {
                      onSuccess: () => {
                        toast.success(`“${deactivate.name}” deactivated`);
                        setDeactivate(null);
                      },
                      onError: (e) => {
                        setDeactivate(null);
                        toast.error(message(e));
                      },
                    },
                  )
                }
              >
                {update.isPending ? 'Deactivating…' : 'Deactivate'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function RenameDialog({ d, onClose }: { d: DesignationDto; onClose: () => void }) {
  const update = useUpdateDesignation();
  const [name, setName] = useState(d.name);
  const [error, setError] = useState<string | null>(null);
  const n = name.trim();
  return (
    <Dialog open onOpenChange={(o) => !o && !update.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename designation</DialogTitle>
          <DialogDescription>Renaming updates everyone who holds “{d.name}”.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!n || n === d.name) return;
            setError(null);
            update.mutate(
              { id: d.id, name: n },
              {
                onSuccess: () => {
                  toast.success('Designation renamed');
                  onClose();
                },
                onError: (err) =>
                  setError(
                    err instanceof ApiError && err.status === 409
                      ? 'That designation already exists.'
                      : message(err),
                  ),
              },
            );
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="des-name">Name</Label>
            <Input
              id="des-name"
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!n || n === d.name || update.isPending}>
              {update.isPending ? 'Saving…' : 'Rename'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
