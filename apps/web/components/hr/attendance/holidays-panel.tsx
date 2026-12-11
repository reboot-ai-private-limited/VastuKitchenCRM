'use client';

import { ChevronLeft, ChevronRight, MapPin, Plus, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  isWbHolidayYear,
  stateLabel,
  wbHolidayRows,
  wbHolidaysToCheck,
  type HolidayDto,
  type HolidaysBulkResultDto,
} from '@vastu/contracts';
import { ConfirmButton } from '@/components/common/confirm-button';
import { StatesPicker } from '@/components/common/state-picker';
import { ErrorState } from '@/components/common/error-state';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
import { ApiError } from '@/lib/api/client';
import {
  useHolidays,
  useRemoveHoliday,
  useSaveHoliday,
  useSaveHolidaysBulk,
} from '@/lib/api/hr-attendance';
import { HolidayImportDialog } from './holidays-import-dialog';
import { businessDate, formatDay } from '@/lib/format';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
/** A one-line account of what a bulk save did, for a toast. */
export function bulkSummary(r: HolidaysBulkResultDto): string {
  const parts = [`${r.created} added`];
  if (r.duplicates) parts.push(`${r.duplicates} already there`);
  if (r.locked) parts.push(`${r.locked} in finalized months`);
  if (r.failed) parts.push(`${r.failed} failed`);
  return parts.join(', ');
}
const weekday = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** The holiday list for a year. A holiday is a paid day off. */
export function HolidaysPanel({ canEdit }: { canEdit: boolean }) {
  const [year, setYear] = useState(Number(businessDate().slice(0, 4)));
  const q = useHolidays(year);
  const remove = useRemoveHoliday();
  const [editing, setEditing] = useState<HolidayDto | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const bulk = useSaveHolidaysBulk();
  const wbYear = isWbHolidayYear(year) ? year : null;

  function loadWestBengal() {
    if (!wbYear) return;
    bulk.mutate(wbHolidayRows(wbYear), {
      onSuccess: (r) => toast.success(`West Bengal ${wbYear}: ${bulkSummary(r)}`),
      onError: (e) => toast.error(message(e)),
    });
  }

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
            <>
              <Button variant="outline" onClick={() => setImporting(true)}>
                <Upload /> Import
              </Button>
              <Button variant="outline" onClick={() => setEditing('new')}>
                <Plus /> Add holidays
              </Button>
            </>
          )}
        </div>
      </div>
      {canEdit && wbYear && (
        <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm">
          <p className="text-muted-foreground min-w-0 flex-1">
            The West Bengal government list for {wbYear} (public and state holidays, from the Finance
            Department notification). Holidays already on the list are skipped. Check before use:{' '}
            {[...new Set(wbHolidaysToCheck(wbYear).map((h) => h.name.replace(/^Day before /, '')))].join(', ')}.
            These follow the moon and can move a day; the state issues a separate order if they do.
          </p>
          <Button variant="outline" size="sm" onClick={loadWestBengal} disabled={bulk.isPending}>
            <MapPin /> {bulk.isPending ? 'Loading…' : `Load West Bengal holidays for ${wbYear}`}
          </Button>
        </div>
      )}
      {q.isPending ? (
        <Skeleton className="m-4 h-24" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <p className="text-muted-foreground px-4 py-6 text-sm">No holidays in {year} yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Holiday</TableHead>
              <TableHead>Applies to</TableHead>
              <TableHead className="w-px">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.map((h) => (
              <TableRow key={h.id}>
                <TableCell className="tabular text-muted-foreground">
                  {weekday(h.date)}, {formatDay(h.date).replace(/ \d{4}$/, '')}
                </TableCell>
                <TableCell className="font-medium">
                  {h.name}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {h.states.length ? h.states.map(stateLabel).join(', ') : 'All states'}
                </TableCell>
                <TableCell>
                  {canEdit && (
                    <span className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(h)}>
                        Edit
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
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && editing !== 'new' && (
        <HolidayDialog holiday={editing} onClose={() => setEditing(null)} />
      )}
      {editing === 'new' && <AddHolidaysDialog year={year} onClose={() => setEditing(null)} />}
      {importing && (
        <HolidayImportDialog existing={q.data ?? []} onClose={() => setImporting(false)} />
      )}
    </section>
  );
}

function HolidayDialog({ holiday, onClose }: { holiday: HolidayDto; onClose: () => void }) {
  const save = useSaveHoliday(holiday.id);
  const [date, setDate] = useState(holiday.date);
  const [name, setName] = useState(holiday.name);
  const [states, setStates] = useState<string[]>(holiday.states);
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Give it a name.');
    save.mutate(
      { date, name: name.trim(), states },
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
            <DialogTitle>Edit {holiday.name}</DialogTitle>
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
            <StatesPicker
              id="hol-states"
              value={states}
              onChange={setStates}
              placeholder="Everyone, or add a state"
            />
          </div>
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

let nextRowKey = 1;
interface DraftRow {
  key: number;
  date: string;
  name: string;
  /** Why the last save skipped this row; shown next to it. */
  problem?: string;
}

/** Several holidays in one go: a list of days and names, with the states they apply to shared by all. */
function AddHolidaysDialog({ year, onClose }: { year: number; onClose: () => void }) {
  const bulk = useSaveHolidaysBulk();
  const blank = (date = ''): DraftRow => ({ key: nextRowKey++, date, name: '' });
  const [rows, setRows] = useState<DraftRow[]>(() => [blank(`${year}-01-01`)]);
  const [states, setStates] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const patch = (key: number, p: Partial<DraftRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p, problem: undefined } : r)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const filled = rows.filter((r) => r.name.trim() || r.date);
    if (filled.length === 0) return setError('Add at least one holiday.');
    if (filled.some((r) => !r.name.trim() || !r.date)) return setError('Every row needs a date and a name.');
    bulk.mutate(
      filled.map((r) => ({ date: r.date, name: r.name.trim(), states })),
      {
        onSuccess: (res) => {
          const failed = new Map(res.results.filter((r) => r.status !== 'created').map((r) => [r.row, r.message ?? r.status]));
          if (failed.size === 0) {
            toast.success(bulkSummary(res));
            return onClose();
          }
          toast.message(bulkSummary(res));
          // Keep only the rows that were not saved, so fixing them and saving again is enough.
          setRows(filled.flatMap((r, i) => (failed.has(i + 1) ? [{ ...r, problem: failed.get(i + 1)! }] : [])));
          setError('Some rows were not saved. The others are in.');
        },
        onError: (err) => setError(message(err)),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !bulk.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add holidays</DialogTitle>
            <DialogDescription>
              Attendance, working days and salary pick them up straight away. Up to 100 at a time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="hol-states">Only for states (optional, for all the rows)</Label>
            <StatesPicker
              id="hol-states"
              value={states}
              onChange={setStates}
              placeholder="Everyone, or add a state"
            />
          </div>
          <ul className="space-y-3">
            {rows.map((r, i) => (
              <li key={r.key} className="space-y-1.5 rounded-lg border p-3">
                <div className="grid gap-2 sm:grid-cols-[10.5rem_1fr_auto]">
                  <Input
                    type="date"
                    aria-label={`Date, row ${i + 1}`}
                    value={r.date}
                    onChange={(e) => patch(r.key, { date: e.target.value })}
                  />
                  <Input
                    maxLength={80}
                    aria-label={`Name, row ${i + 1}`}
                    placeholder="Durga Puja (Dashami)"
                    value={r.name}
                    onChange={(e) => patch(r.key, { name: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove row ${i + 1}`}
                    disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    <X />
                  </Button>
                </div>
                {r.problem && <p className="text-danger text-sm">{r.problem}</p>}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={rows.length >= 100}
            onClick={() => setRows((rs) => [...rs, blank(rs.at(-1)?.date ?? '')])}
          >
            <Plus /> Add row
          </Button>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={bulk.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={bulk.isPending}>
              {bulk.isPending ? 'Saving…' : `Save ${rows.length === 1 ? 'holiday' : `${rows.length} holidays`}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
