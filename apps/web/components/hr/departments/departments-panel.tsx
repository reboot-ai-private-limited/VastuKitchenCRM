'use client';

import { saveDepartmentBodySchema, type DepartmentDto } from '@vastu/contracts';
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
import { Badge } from '@/components/ui/badge';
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
import { Switch } from '@/components/ui/switch';
import { ApiError } from '@/lib/api/client';
import { useDeleteDepartment, useDepartments, useSaveDepartment } from '@/lib/api/hr-departments';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { NoteBox, Panel } from '../ui/primitives';

/** HR Masters → Organisation → Departments: the groups people belong to. */
export function DepartmentsPanel({ canEdit }: { canEdit: boolean }) {
  const q = useDepartments();
  const [editing, setEditing] = useState<DepartmentDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Departments</h2>
          <p className="text-muted-foreground max-w-prose text-sm">
            Sales, design, factory and so on. Pick one for each person when onboarding.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setEditing('new')}>
            <Plus /> Add department
          </Button>
        )}
      </div>
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" aria-hidden />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">
          No departments yet.
        </p>
      ) : (
        <Panel>
          <ul className="divide-y">
            {q.data.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm font-medium',
                    !d.active && 'text-muted-foreground line-through',
                  )}
                >
                  {d.name} {!d.active && <Badge variant="outline">Off</Badge>}
                </span>
                <span className="text-muted-foreground tabular text-xs">
                  {d.employeeCount} {d.employeeCount === 1 ? 'person' : 'people'}
                </span>
                {canEdit && (
                  <Button variant="ghost" size="sm" onClick={() => setEditing(d)}>
                    Rename / remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <NoteBox>
        A department is not an access role. What people can open is set by their role.
      </NoteBox>
      {editing && (
        <DepartmentDialog
          key={editing === 'new' ? 'new' : editing.id}
          department={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function DepartmentDialog({
  department,
  onClose,
}: {
  department: DepartmentDto | null;
  onClose: () => void;
}) {
  const save = useSaveDepartment(department?.id ?? null);
  const remove = useDeleteDepartment();
  const { user: me } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const canDelete = !!department && department.employeeCount === 0 && me?.role === 'ADMIN' && me.isLead;
  const busy = save.isPending || remove.isPending;
  const [name, setName] = useState(department?.name ?? '');
  const [active, setActive] = useState(department?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = saveDepartmentBodySchema.safeParse({ name, active });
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
            <DialogTitle>{department ? `Edit ${department.name}` : 'Add department'}</DialogTitle>
            <DialogDescription>Rename it, or switch it off once nobody is in it.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="dep-name" className="text-xs font-medium">
              Department name
            </Label>
            <Input
              id="dep-name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {department && (
            <div className="flex items-center gap-2">
              <Switch id="dep-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="dep-active" className="text-sm">
                In use
              </Label>
            </div>
          )}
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
                <AlertDialogTitle>Delete {department?.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the department for good. It cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(department!.id, {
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
