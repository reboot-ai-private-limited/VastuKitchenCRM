'use client';

import { saveDepartmentBodySchema, type DepartmentDto } from '@vastu/contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ErrorState } from '@/components/common/error-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useDepartments, useSaveDepartment } from '@/lib/api/hr-departments';
import { cn } from '@/lib/utils';
import { NoteBox, Panel } from '../ui/primitives';

/** HR Masters → Organisation → Departments: the groups people belong to, each with a head. */
export function DepartmentsPanel({ canEdit }: { canEdit: boolean }) {
  const q = useDepartments();
  const [editing, setEditing] = useState<DepartmentDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Departments</h2>
          <p className="text-muted-foreground max-w-prose text-sm">Sales, design, factory and so on. Pick one for each person when onboarding.</p>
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
        <p className="text-muted-foreground bg-card rounded-xl border p-6 text-center text-sm">No departments yet.</p>
      ) : (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Department</TableHead>
                <TableHead className="text-right">Employees</TableHead>
                <TableHead>Head</TableHead>
                <TableHead className="w-px">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className={cn('font-medium', !d.active && 'text-muted-foreground line-through')}>
                    {d.name} {!d.active && <Badge variant="outline">Off</Badge>}
                  </TableCell>
                  <TableCell className="tabular text-right">{d.employeeCount}</TableCell>
                  <TableCell>{d.head ?? '—'}</TableCell>
                  <TableCell>
                    {canEdit && (
                      <Button variant="ghost" size="sm" onClick={() => setEditing(d)}>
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
      <NoteBox>A department is not an access role. What people can open is set by their designation and in Settings → Roles and permissions.</NoteBox>
      {editing && <DepartmentDialog key={editing === 'new' ? 'new' : editing.id} department={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function DepartmentDialog({ department, onClose }: { department: DepartmentDto | null; onClose: () => void }) {
  const save = useSaveDepartment(department?.id ?? null);
  const [name, setName] = useState(department?.name ?? '');
  const [head, setHead] = useState(department?.head ?? '');
  const [active, setActive] = useState(department?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = saveDepartmentBodySchema.safeParse({ name, head: head.trim() || null, active });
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
            <DialogDescription>The head is just a name here; they need not use the app.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="dep-name" className="text-xs font-medium">Department name</Label>
            <Input id="dep-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dep-head" className="text-xs font-medium">Department head</Label>
            <Input id="dep-head" maxLength={80} value={head} onChange={(e) => setHead(e.target.value)} />
          </div>
          {department && (
            <div className="flex items-center gap-2">
              <Switch id="dep-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="dep-active" className="text-sm">In use</Label>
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
