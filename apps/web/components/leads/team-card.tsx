'use client';

import { LEAD_TEAM_PARTS, type LeadDto, type LeadTeamPart, type RoleName } from '@vastu/contracts';
import { Star, UserPlus, Users, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api/client';
import { useAddLeadMember, useLeadTeamCandidates, useRemoveLeadMember } from '@/lib/api/leads';
import { useAuth } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/hr';
import { cn } from '@/lib/utils';

export const PART_LABEL: Record<LeadTeamPart, string> = {
  MEASUREMENT: 'Measurement',
  DESIGN: 'Design',
  ESTIMATE: 'Estimate',
  OTHER: 'Other',
};

/** The department whose people do a part; a department lead adds only their own. */
const PART_ROLE: Partial<Record<LeadTeamPart, RoleName>> = {
  MEASUREMENT: 'MEASUREMENT',
  DESIGN: 'DESIGNER',
  ESTIMATE: 'ESTIMATION',
};

interface Person {
  id: string;
  name: string;
  role: string;
  part: LeadTeamPart;
  lead?: boolean;
}

/**
 * Everyone working on the lead besides its owner: measurer, designers, estimators, anyone else.
 * They see the lead on the web and the phone and get its alerts. Admin, the owner, the Sales
 * leader, or a department lead (for their own people) add and remove them; the API checks.
 */
export function TeamCard({ lead, locked }: { lead: LeadDto; locked: boolean }) {
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const remove = useRemoveLeadMember(lead.id);

  const people: Person[] = [
    ...lead.team.map((m) => ({ id: m.id, name: m.name, role: m.role, part: m.part })),
    ...lead.estimators.map((e) => ({
      id: e.id,
      name: e.name,
      role: 'ESTIMATION',
      part: 'ESTIMATE' as const,
      lead: e.lead,
    })),
  ];
  const isOwner = user?.id === lead.assignedTo?.id;
  // A Measurement or Estimation team lead the Admin switched off adds nobody.
  const isLead = user?.isLead && !lead.teamLeadsCannotAssign.includes(user.role);
  const parts = manageableParts(user?.role, isLead, isOwner);
  const mayChange = (p: Person) =>
    user?.role === 'ADMIN' ||
    user?.id === lead.assignedTo?.id ||
    (user?.role === 'SALES' && user.isLead) ||
    (isLead === true && user?.role === p.role);

  if (people.length === 0 && (parts.length === 0 || locked)) return null;

  return (
    <div className="bg-card flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5">
      <Users className="text-muted-foreground size-4" aria-hidden />
      <span className="text-sm font-medium">Team</span>
      {people.length === 0 ? (
        <span className="text-muted-foreground text-sm">Nobody added yet</span>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {people.map((p) => (
            <li
              key={`${p.id}-${p.part}`}
              className={cn(
                'bg-secondary inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2 text-xs',
                p.lead && 'bg-primary-soft text-primary font-medium',
              )}
            >
              {p.lead && <Star className="size-3 fill-current" aria-label="Team lead" />}
              {p.name}
              <span className="text-muted-foreground">· {PART_LABEL[p.part]}</span>
              {!locked && mayChange(p) ? (
                <button
                  type="button"
                  aria-label={`Remove ${p.name}`}
                  className="hover:bg-background ml-0.5 grid size-4 place-items-center rounded-full"
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(p.id, {
                      onSuccess: () => toast.success(`${p.name} removed`),
                      onError: (e) =>
                        toast.error(e instanceof ApiError ? e.message : 'Could not remove'),
                    })
                  }
                >
                  <X className="size-3" />
                </button>
              ) : (
                <span className="w-1" />
              )}
            </li>
          ))}
        </ul>
      )}
      {!locked && parts.length > 0 && (
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAdding(true)}>
          <UserPlus /> Add person
        </Button>
      )}
      {adding && <AddMemberDialog lead={lead} parts={parts} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Which parts this person may staff: all of them, or only their own department's. */
function manageableParts(
  role: RoleName | undefined,
  isLead: boolean | undefined,
  isOwner: boolean,
): LeadTeamPart[] {
  if (role === 'ADMIN' || isOwner || (role === 'SALES' && isLead)) return [...LEAD_TEAM_PARTS];
  if (!isLead) return [];
  return LEAD_TEAM_PARTS.filter((p) => PART_ROLE[p] === role);
}

function AddMemberDialog({
  lead,
  parts,
  onClose,
}: {
  lead: LeadDto;
  parts: LeadTeamPart[];
  onClose: () => void;
}) {
  const [part, setPart] = useState<LeadTeamPart>(parts[0]!);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const people = useLeadTeamCandidates(lead.id, part, true);
  const add = useAddLeadMember(lead.id);
  const onPart = new Set(
    part === 'ESTIMATE'
      ? lead.estimators.map((e) => e.id)
      : lead.team.filter((m) => m.part === part).map((m) => m.id),
  );

  async function submit() {
    setBusy(true);
    try {
      // One at a time: each call rewrites the lead's team.
      for (const userId of picked) await add.mutateAsync({ userId, part });
      toast.success('Added to the team');
      onClose();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Could not add');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to the team</DialogTitle>
          <DialogDescription>
            They see {lead.name} on the web and their phone, and get its alerts.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="team-part">For</Label>
            <Select
              value={part}
              onValueChange={(v) => {
                setPart(v as LeadTeamPart);
                setPicked([]);
              }}
            >
              <SelectTrigger id="team-part" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {parts.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PART_LABEL[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">People</legend>
            <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border p-2">
              {people.isPending && <li className="text-muted-foreground text-sm">Loading…</li>}
              {(people.data ?? []).map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-2 py-1 text-sm">
                    <Checkbox
                      checked={onPart.has(p.id) || picked.includes(p.id)}
                      disabled={onPart.has(p.id)}
                      onCheckedChange={(v) =>
                        setPicked((cur) =>
                          v === true ? [...cur, p.id] : cur.filter((x) => x !== p.id),
                        )
                      }
                    />
                    <span>
                      {p.name}
                      {part === 'OTHER' &&
                        ` · ${ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role}`}
                      {onPart.has(p.id) && (
                        <span className="text-muted-foreground"> · already added</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {people.data?.length === 0 && (
              <p className="text-muted-foreground text-xs">Nobody active in that department.</p>
            )}
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button disabled={picked.length === 0 || busy} onClick={() => void submit()}>
            {busy ? 'Adding…' : picked.length > 1 ? `Add ${picked.length} people` : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
