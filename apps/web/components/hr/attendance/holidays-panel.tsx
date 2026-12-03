'use client';

import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { HolidayDto } from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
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
import { useHolidays, useRemoveHoliday, useSaveHoliday } from '@/lib/api/hr-attendance';
import { businessDate, formatDay } from '@/lib/format';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
const weekday = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** The holiday list for a year. A holiday is a paid day off; an optional one is a working day people may take as leave. */
export function HolidaysPanel({ canEdit }: { canEdit: boolean }) {
  const [year, setYear] = useState(Number(businessDate().slice(0, 4)));
  const q = useHolidays(year);
  const remove = useRemoveHoliday();
  const [editing, setEditing] = useState<HolidayDto | 'new' | null>(null);

  return (
    <section className="bg-card rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="font-semibold">Holidays</h2>
          <p className="text-muted-foreground text-sm">
            Paid days off. Attendance, working days and salary leave them out. A state holiday
            applies to people working in that state.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-lg border p-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous year"
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="tabular min-w-14 text-center text-sm font-medium">{year}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next year"
              onClick={() => setYear(year + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
          {canEdit && (
            <Button variant="outline" onClick={() => setEditing('new')}>
              <Plus /> Add holiday
            </Button>
          )}
        </div>
      </div>
      {q.isPending ? (
        <Skeleton className="m-4 h-24" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground px-4 py-6 text-sm">No holidays in {year} yet.</p>
      ) : (
        <ul className="divide-y text-sm">
          {q.data.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="tabular text-muted-foreground w-28 shrink-0">
                {weekday(h.date)}, {formatDay(h.date).replace(/ \d{4}$/, '')}
              </span>
              <span className="min-w-0 flex-1 font-medium">{h.name}</span>
              {h.optional && <Badge variant="outline">Optional</Badge>}
              <span className="text-muted-foreground text-xs">
                {h.states.length ? h.states.join(', ') : 'All states'}
              </span>
              {canEdit && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${h.name}`}
                    onClick={() => setEditing(h)}
                  >
                    <Pencil />
                  </Button>
                  <ConfirmButton
                    title={`Remove ${h.name}?`}
                    description="That day becomes a working day again, including in months already worked out."
                    onConfirm={() =>
                      remove.mutate(h.id, {
                        onSuccess: () => toast.success('Holiday removed'),
                        onError: (e) => toast.error(message(e)),
                      })
                    }
                  >
                    <Button variant="ghost" size="icon" aria-label={`Remove ${h.name}`}>
                      <Trash2 />
                    </Button>
                  </ConfirmButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <HolidayDialog
          holiday={editing === 'new' ? null : editing}
          year={year}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function HolidayDialog({
  holiday,
  year,
  onClose,
}: {
  holiday: HolidayDto | null;
  year: number;
  onClose: () => void;
}) {
  const save = useSaveHoliday(holiday?.id ?? null);
  const [date, setDate] = useState(holiday?.date ?? `${year}-01-01`);
  const [name, setName] = useState(holiday?.name ?? '');
  const [states, setStates] = useState((holiday?.states ?? []).join(', '));
  const [optional, setOptional] = useState(holiday?.optional ?? false);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const codes = states
      .toUpperCase()
      .split(/[\s,]+/)
      .filter(Boolean);
    if (codes.some((c) => !/^[A-Z]{2}$/.test(c)))
      return setError('States are two-letter codes, e.g. WB, MH.');
    if (!name.trim()) return setError('Give it a name.');
    save.mutate(
      { date, name: name.trim(), states: codes, optional },
      {
        onSuccess: () => {
          toast.success('Holiday saved');
          onClose();
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{holiday ? `Edit ${holiday.name}` : 'Add a holiday'}</DialogTitle>
            <DialogDescription>
              Attendance, working days and salary pick it up straight away.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[11rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="hol-date">Date</Label>
              <Input
                id="hol-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hol-name">Name</Label>
              <Input
                id="hol-name"
                maxLength={80}
                placeholder="Durga Puja (Dashami)"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hol-states">Only for states (optional)</Label>
            <Input
              id="hol-states"
              className="uppercase"
              placeholder="Empty = everyone; or WB, SK"
              value={states}
              onChange={(e) => setStates(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={optional} onCheckedChange={setOptional} /> Optional (restricted): a
            working day people may take off as leave
          </label>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
