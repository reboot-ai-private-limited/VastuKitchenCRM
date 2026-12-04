'use client';

import type { LeadDto } from '@vastu/contracts';
import { Calculator, Pencil, Star } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useEstimatorCandidates, useSetEstimators } from '@/lib/api/leads';
import { cn } from '@/lib/utils';

/**
 * Who is estimating this lead. The Admin, the Sales leader or the Estimation head assigns them
 * (usually after measurement); they carry over to the project team when the lead is won.
 */
export function EstimatorsCard({ lead, canEdit }: { lead: LeadDto; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  // With nobody assigned there is nothing to show: assigning lives in the lead's ⋯ menu.
  if (lead.estimators.length === 0) return null;
  return (
    <div className="bg-card flex flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5">
      <Calculator className="text-muted-foreground size-4" aria-hidden />
      <span className="text-sm font-medium">Estimation</span>
      {lead.estimators.length === 0 ? (
        <span className="text-muted-foreground text-sm">Nobody assigned</span>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {lead.estimators.map((e) => (
            <li
              key={e.id}
              className={cn(
                'bg-secondary inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
                e.lead && 'bg-primary-soft text-primary font-medium',
              )}
            >
              {e.lead && <Star className="size-3 fill-current" aria-label="Team lead" />}
              {e.name}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setOpen(true)}>
          <Pencil /> {lead.estimators.length ? 'Change' : 'Assign estimators'}
        </Button>
      )}
      {open && <EstimatorsDialog lead={lead} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function EstimatorsDialog({ lead, onClose }: { lead: LeadDto; onClose: () => void }) {
  const people = useEstimatorCandidates(true);
  const save = useSetEstimators();
  const [ids, setIds] = useState(lead.estimators.map((e) => e.id));
  const [leadId, setLeadId] = useState(lead.estimators.find((e) => e.lead)?.id ?? null);
  const effectiveLead = leadId && ids.includes(leadId) ? leadId : (ids[0] ?? null);

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Estimators for {lead.name}</DialogTitle>
          <DialogDescription>
            They see this lead, prepare the estimate and mark it done. The ★ lead gets the alerts.
            When the lead is won they join the project for the final BOQ.
          </DialogDescription>
        </DialogHeader>
        {people.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : people.isError ? (
          <p className="text-danger text-sm">Couldn’t load the Estimation team.</p>
        ) : people.data.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No active Estimation staff yet. Add them under Employees.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {people.data.map((u) => {
              const on = ids.includes(u.id);
              return (
                <li key={u.id} className="flex items-center gap-3 px-3 py-2">
                  <Checkbox
                    id={`est-${u.id}`}
                    checked={on}
                    onCheckedChange={(c) =>
                      setIds((cur) => (c === true ? [...cur, u.id] : cur.filter((x) => x !== u.id)))
                    }
                  />
                  <label
                    htmlFor={`est-${u.id}`}
                    className="flex-1 cursor-pointer text-sm font-medium"
                  >
                    {u.name}
                  </label>
                  {on && (
                    <button
                      type="button"
                      aria-pressed={effectiveLead === u.id}
                      onClick={() => setLeadId(u.id)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs',
                        effectiveLead === u.id
                          ? 'bg-primary-soft text-primary font-medium'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Star className={cn('size-3', effectiveLead === u.id && 'fill-current')} />
                      {effectiveLead === u.id ? 'Lead' : 'Make lead'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending}
            onClick={() =>
              save.mutate(
                { id: lead.id, userIds: ids, leadId: effectiveLead },
                {
                  onSuccess: () => {
                    toast.success('Estimators saved. They have been told.');
                    onClose();
                  },
                  onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Couldn’t save.'),
                },
              )
            }
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
