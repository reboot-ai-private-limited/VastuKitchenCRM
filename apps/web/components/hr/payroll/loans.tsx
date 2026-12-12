'use client';

import { HandCoins, Pause, Plus, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { LoanDto } from '@vastu/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Surface, SurfaceContent, SurfaceDescription, SurfaceHeader, SurfaceTitle } from '@/components/hr/ui/surface';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError } from '@/lib/api/client';
import { useCreateLoan, useLoans, useUpdateLoan } from '@/lib/api/hr-loans';
import { businessDate, formatDay, formatINR } from '@/lib/format';
import { currentMonth, monthLabel, shiftMonth } from '@/lib/hr';

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
const KIND = { ADVANCE: 'Salary advance', LOAN: 'Loan' } as const;

/** All open loans and advances (Payroll → Loans). */
export function LoansOverview({
  onOpen,
}: {
  onOpen: (p: { userId: string; name: string }) => void;
}) {
  const q = useLoans({ status: 'ACTIVE' });
  if (q.isPending) return <Skeleton className="h-24 w-full rounded-xl" />;
  const rows = (q.data ?? []).filter((l) => l.outstanding > 0);
  const owed = new Map<string, number>();
  for (const l of rows) owed.set(l.userId, (owed.get(l.userId) ?? 0) + l.outstanding);
  if (rows.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        No loans or advances being recovered. Give one from Employees → row menu → Loans.
      </p>
    );
  return (
    <div className="bg-card shadow-card overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>What</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="text-right">A month</TableHead>
            <TableHead className="text-right">Left</TableHead>
            <TableHead className="text-right">Person owes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((l) => (
            <TableRow
              key={l.id}
              className="cursor-pointer"
              onClick={() => onOpen({ userId: l.userId, name: l.userName })}
            >
              <TableCell className="font-medium">{l.userName}</TableCell>
              <TableCell>{KIND[l.kind]}</TableCell>
              <TableCell className="tabular text-right">{formatINR(l.amount)}</TableCell>
              <TableCell className="tabular text-right">{l.monthlyRecovery === null ? 'As pay allows' : formatINR(l.monthlyRecovery)}</TableCell>
              <TableCell className="tabular text-right font-semibold">
                {formatINR(l.outstanding)}
              </TableCell>
              <TableCell className="tabular text-muted-foreground text-right">
                {formatINR(owed.get(l.userId) ?? 0)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** One person's loans and advances: give one, pause a month, change the instalment, close early. */
export function LoansSheet({
  person,
  canEdit,
  onClose,
}: {
  person: { userId: string; name: string };
  canEdit: boolean;
  onClose: () => void;
}) {
  const q = useLoans({ userId: person.userId });
  const [adding, setAdding] = useState(false);
  return (
    <Surface open onOpenChange={(o) => !o && onClose()}>
      <SurfaceContent className="w-full overflow-y-auto sm:max-w-lg">
        <SurfaceHeader>
          <SurfaceTitle>Loans and advances · {person.name}</SurfaceTitle>
          <SurfaceDescription>
            Recovered from salary each month, starting from the month you pick. Anything left is
            taken in their final settlement.
          </SurfaceDescription>
        </SurfaceHeader>
        <div className="space-y-4 px-4 pb-6">
          {canEdit && !adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Give a loan or advance
            </Button>
          )}
          {adding && <NewLoan userId={person.userId} onDone={() => setAdding(false)} />}
          {q.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : q.data?.length ? (
            q.data.map((l) => <LoanCard key={l.id} loan={l} canEdit={canEdit} />)
          ) : (
            <p className="text-muted-foreground text-sm">None yet.</p>
          )}
        </div>
      </SurfaceContent>
    </Surface>
  );
}

export function NewLoan({ userId, onDone }: { userId: string; onDone: () => void }) {
  const create = useCreateLoan();
  const [kind, setKind] = useState<LoanDto['kind']>('ADVANCE');
  const [amount, setAmount] = useState('');
  const [monthly, setMonthly] = useState('');
  const [issuedOn, setIssuedOn] = useState(businessDate());
  const [startMonth, setStartMonth] = useState(currentMonth());
  const [note, setNote] = useState('');
  const n = (t: string) => Number(t.replace(/,/g, ''));
  const months = n(amount) > 0 && n(monthly) > 0 ? Math.ceil(n(amount) / n(monthly)) : null;
  return (
    <form
      className="space-y-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!(n(amount) > 0)) return toast.error('Enter the amount.');
        create.mutate(
          {
            userId,
            kind,
            amount: n(amount),
            monthlyRecovery: n(monthly) > 0 ? n(monthly) : null,
            issuedOn,
            startMonth,
            note: note.trim() || null,
          },
          {
            onSuccess: () => {
              toast.success('Added');
              onDone();
            },
            onError: (err) => toast.error(message(err)),
          },
        );
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="ln-kind" className="text-xs">
            What
          </Label>
          <Select value={kind} onValueChange={(v) => setKind(v as LoanDto['kind'])}>
            <SelectTrigger id="ln-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ADVANCE">Salary advance</SelectItem>
              <SelectItem value="LOAN">Loan</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ln-on" className="text-xs">
            Given on
          </Label>
          <Input
            id="ln-on"
            type="date"
            value={issuedOn}
            onChange={(e) => setIssuedOn(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ln-amt" className="text-xs">
            Amount (₹)
          </Label>
          <Input
            id="ln-amt"
            inputMode="decimal"
            className="tabular"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ln-mon" className="text-xs">
            Recover each month (₹, optional)
          </Label>
          <Input
            id="ln-mon"
            inputMode="decimal"
            className="tabular"
            value={monthly}
            placeholder="Blank: as much as the pay allows"
            onChange={(e) => setMonthly(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ln-start" className="text-xs">
            From the payroll of
          </Label>
          <Select value={startMonth} onValueChange={setStartMonth}>
            <SelectTrigger id="ln-start">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[-1, 0, 1, 2, 3].map((d) => {
                const m = shiftMonth(currentMonth(), d);
                return (
                  <SelectItem key={m} value={m}>
                    {monthLabel(m)}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ln-note" className="text-xs">
            Note
          </Label>
          <Input
            id="ln-note"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Medical emergency"
          />
        </div>
      </div>
      {months && (
        <p className="text-muted-foreground text-xs">
          Paid back in about {months} month{months === 1 ? '' : 's'}.
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={create.isPending}>
          Add
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function LoanCard({ loan: l, canEdit }: { loan: LoanDto; canEdit: boolean }) {
  const update = useUpdateLoan(l.id);
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  // The month a pause applies to: this month, or the start month when it is later.
  const next = l.startMonth > currentMonth() ? l.startMonth : currentMonth();
  const paused = l.skipMonths.includes(next);
  const done = l.status === 'CLOSED' || l.outstanding <= 0;
  const fail = (e: unknown) => toast.error(message(e));
  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">
          <HandCoins className="mr-1 inline size-4" aria-hidden />
          {KIND[l.kind]} · {formatINR(l.amount)}
        </p>
        {l.status === 'CLOSED' ? (
          <Badge variant="outline">Closed</Badge>
        ) : l.outstanding <= 0 ? (
          <Badge>Paid back</Badge>
        ) : (
          <Badge variant="secondary">{formatINR(l.outstanding)} left</Badge>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Given {formatDay(l.issuedOn)} · {l.monthlyRecovery === null ? 'as much as the pay allows each month' : `${formatINR(l.monthlyRecovery)} a month`} from{' '}
        {monthLabel(l.startMonth)}
        {l.note && ` · ${l.note}`}
        {l.closedNote && ` · closed: ${l.closedNote}`}
      </p>
      {l.recoveries.length > 0 && (
        <p className="text-xs">
          Recovered:{' '}
          {l.recoveries.map((r) => `${monthLabel(r.month)} ${formatINR(r.amount)}`).join(' · ')}
        </p>
      )}
      {l.skipMonths.length > 0 && (
        <p className="text-xs">Paused: {l.skipMonths.map(monthLabel).join(', ')}</p>
      )}
      {canEdit && !done && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() =>
              update.mutate(
                {
                  skipMonths: paused
                    ? l.skipMonths.filter((m) => m !== next)
                    : [...l.skipMonths, next],
                },
                {
                  onSuccess: () =>
                    toast.success(
                      paused
                        ? `Recovered again in ${monthLabel(next)}`
                        : `Paused for ${monthLabel(next)}`,
                    ),
                  onError: fail,
                },
              )
            }
          >
            <Pause /> {paused ? `Resume ${monthLabel(next)}` : `Pause ${monthLabel(next)}`}
          </Button>
          {!closing ? (
            <Button size="sm" variant="ghost" onClick={() => setClosing(true)}>
              <XCircle /> Close early
            </Button>
          ) : (
            <>
              <Input
                aria-label="Why"
                className="h-8 w-48"
                placeholder="Paid back in cash / waived"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Button
                size="sm"
                disabled={note.trim().length < 3 || update.isPending}
                onClick={() =>
                  update.mutate(
                    { close: { note: note.trim() } },
                    { onSuccess: () => toast.success('Closed'), onError: fail },
                  )
                }
              >
                Close
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
