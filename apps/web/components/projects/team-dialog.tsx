'use client';

import type { ProjectDto, StaffRole } from '@vastu/contracts';
import { Pencil, Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useSetTeam, useTeamCandidates } from '@/lib/api/projects';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';

/** Departments in the order a kitchen job goes through them. */
export const TEAM_ORDER: readonly StaffRole[] = [
  'SALES',
  'MEASUREMENT',
  'DESIGNER',
  'TECHNICIAN',
  'ESTIMATION',
  'PRODUCTION',
  'OFFICE',
  'FACTORY',
  'ACCOUNTS',
  'DISPATCH',
  'INSTALLATION',
];

/**
 * The project team, one block per department: who is on it and who leads it. The Admin staffs any
 * department; a team leader / head staffs their own (the Factory GM adds the factory crew).
 */
export function TeamDialog({ project, onClose }: { project: ProjectDto; onClose: () => void }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState<StaffRole | null>(null);
  const mayEdit = (dept: StaffRole) =>
    user?.role === 'SALES' ? !!project.assignedSales && project.stage !== 'CLOSED' : user?.role === 'ADMIN' || (user?.isLead === true && user.role === dept);
  const depts = TEAM_ORDER.filter((d) => mayEdit(d) || project.members.some((m) => m.role === d));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Project team</DialogTitle>
          <DialogDescription>
            Everyone here can open the project, chat and work their team’s production stage. The ★
            team lead gets the alerts.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {depts.map((dept) =>
            editing === dept ? (
              <TeamEditor
                key={dept}
                project={project}
                dept={dept}
                onDone={() => setEditing(null)}
              />
            ) : (
              <section key={dept} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{ROLE_LABEL[dept]}</h3>
                  {mayEdit(dept) && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(dept)}>
                      <Pencil /> {project.members.some((m) => m.role === dept) ? 'Change' : 'Add'}
                    </Button>
                  )}
                </div>
                <TeamNames project={project} dept={dept} />
              </section>
            ),
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Gopal ★, Raju" for one department, or "Nobody yet". */
export function TeamNames({ project, dept }: { project: ProjectDto; dept: StaffRole }) {
  const people = project.members
    .filter((m) => m.role === dept)
    .sort((a, b) => Number(b.teamLead) - Number(a.teamLead));
  if (people.length === 0) return <p className="text-muted-foreground text-xs">Nobody yet</p>;
  return (
    <ul className="mt-1 flex flex-wrap gap-1.5">
      {people.map((m) => (
        <li
          key={m.id}
          className={cn(
            'bg-secondary inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
            m.teamLead && 'bg-primary-soft text-primary font-medium',
          )}
        >
          {m.teamLead && <Star className="size-3 fill-current" aria-label="Team lead" />}
          {m.name}
          {m.waiting && <span className="text-muted-foreground">· joins at dispatch</span>}
        </li>
      ))}
    </ul>
  );
}

function TeamEditor({
  project,
  dept,
  onDone,
}: {
  project: ProjectDto;
  dept: StaffRole;
  onDone: () => void;
}) {
  const candidates = useTeamCandidates(project.id, dept, true);
  const save = useSetTeam(project.id);
  const current = project.members.filter((m) => m.role === dept);
  const [ids, setIds] = useState<string[]>(current.map((m) => m.id));
  const [lead, setLead] = useState<string | null>(current.find((m) => m.teamLead)?.id ?? null);
  const effectiveLead = lead && ids.includes(lead) ? lead : (ids[0] ?? null);

  const toggle = (id: string, on: boolean) =>
    setIds((cur) => (on ? [...cur, id] : cur.filter((x) => x !== id)));

  function submit() {
    save.mutate(
      { dept, userIds: ids, leadId: effectiveLead },
      {
        onSuccess: () => {
          toast.success(`${ROLE_LABEL[dept]} team saved`);
          onDone();
        },
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save the team.'),
      },
    );
  }

  return (
    <section className="border-primary/40 space-y-2 rounded-lg border p-3">
      <h3 className="text-sm font-semibold">{ROLE_LABEL[dept]}</h3>
      {candidates.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : candidates.isError ? (
        <p className="text-danger text-sm">Couldn’t load the people of this team.</p>
      ) : candidates.data.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No active {ROLE_LABEL[dept]} staff yet. Add them under Employees.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {candidates.data.map((u) => {
            const on = ids.includes(u.id);
            return (
              <li key={u.id} className="flex items-center gap-3 px-3 py-2">
                <Checkbox
                  id={`t-${u.id}`}
                  checked={on}
                  onCheckedChange={(c) => toggle(u.id, c === true)}
                />
                <label htmlFor={`t-${u.id}`} className="flex-1 cursor-pointer text-sm">
                  <span className="font-medium">{u.name}</span>
                  {u.designation && (
                    <span className="text-muted-foreground text-xs"> · {u.designation}</span>
                  )}
                </label>
                {on && (
                  <button
                    type="button"
                    onClick={() => setLead(u.id)}
                    aria-pressed={effectiveLead === u.id}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
                      effectiveLead === u.id
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Star className={cn('size-3', effectiveLead === u.id && 'fill-current')} />
                    {effectiveLead === u.id ? 'Team lead' : 'Make lead'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button size="sm" onClick={submit} disabled={save.isPending || candidates.isPending}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </section>
  );
}
