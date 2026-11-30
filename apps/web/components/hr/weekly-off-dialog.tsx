'use client';

import { STAFF_ROLES } from '@vastu/contracts';
import { CalendarOff } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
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
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { useSaveWeeklyOffRules, useWeeklyOffRules } from '@/lib/api/hr';
import { ROLE_LABEL } from '@/lib/hr';

/**
 * Weekly off per role, for teams that rest on a different day (e.g. the factory on Mondays).
 * Empty = the company default. A person's own weekly off (Employees) wins over both.
 */
export function WeeklyOffButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <CalendarOff /> Weekly offs
      </Button>
      {open && <WeeklyOffDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function WeeklyOffDialog({ onClose }: { onClose: () => void }) {
  const q = useWeeklyOffRules(true);
  const save = useSaveWeeklyOffRules();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const rules: Record<string, string> =
    draft ??
    (Object.fromEntries(STAFF_ROLES.map((r) => [r, q.data?.byRole[r] ?? ''])) as Record<
      string,
      string
    >);

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Weekly offs</DialogTitle>
          <DialogDescription>
            Company default: <strong>{q.data?.company ?? '…'}</strong> (Settings). Give a team its
            own day off here; a person’s own weekly off (Employees) wins over both. Examples: SUN,
            MON, SAT:1,3.
          </DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <ul className="divide-y rounded-lg border">
            {STAFF_ROLES.map((r) => (
              <li key={r} className="flex items-center gap-3 px-3 py-2">
                <label htmlFor={`wo-${r}`} className="flex-1 text-sm font-medium">
                  {ROLE_LABEL[r]}
                </label>
                <Input
                  id={`wo-${r}`}
                  className="w-40"
                  placeholder={q.data?.company ?? 'SUN'}
                  value={rules[r] ?? ''}
                  onChange={(e) => setDraft({ ...rules, [r]: e.target.value })}
                />
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || !draft}
            onClick={() =>
              save.mutate(
                Object.fromEntries(
                  Object.entries(rules).map(([k, v]) => [k, v.trim() ? v.trim() : null]),
                ),
                {
                  onSuccess: () => {
                    toast.success(
                      'Weekly offs saved. Regenerate unfinalized salary sheets to apply.',
                    );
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
